/*
 * Timeline edits. Every function mutates the draft `doc` it is given (the store clones the
 * document and records undo history around each call), so they stay simple and testable.
 */
import {
  clipEnd, clipsOnTrack, compactTrack, durationForSource, fitsComp, fitsTrack, groupOf, linkedOf, MAIN_KINDS, mainTrack, makeClip, makeTrack,
  joinScale, keyOnPath, newEase, rawValueAt, scaleSplit, setBaseValue, sourceLength, splitScale, trackKind, trackTypeFor, uid, valueAt,
} from './model.js';
import { compBox, fitFrame } from './comps.js';
import { hasHandle } from './motionPath.js';
import { moveOf } from './moves.js';

const EPS = 1e-4;
const byId = (doc, id) => doc.clips.find((c) => c.id === id);

/**
 * A clip anywhere in the project: the top level first, then inside compound clips / pre-comps
 * (depth first). Only for edits that change the clip itself (properties, keyframes, speed), never
 * for edits that move clips between tracks: those must run on the composition that holds the clip.
 */
export function findClipDeep(doc, id) {
  const walk = (clips) => {
    for (const c of clips || []) if (c.id === id) return c;
    for (const c of clips || []) {
      if (!c.nested) continue;
      const hit = walk(c.nested.clips);
      if (hit) return hit;
    }
    return null;
  };
  return walk(doc?.clips);
}
const propClip = (doc, id) => byId(doc, id) || findClipDeep(doc, id);
const trackOf = (doc, id) => doc.tracks.find((t) => t.id === id);

/** Longest the clip may be given its source (images / text are unlimited). */
export function maxDurationFor(clip, media) {
  if (!media || !['video', 'audio'].includes(clip.kind) || clip.freeze) return Infinity;
  const available = clip.reverse ? clip.in + sourceLength(clip) : media.duration - clip.in;
  return durationForSource(clip, Math.max(0.05, available));
}

export function overlaps(doc, trackId, start, end, ignore = []) {
  return doc.clips.some((c) => c.trackId === trackId && !ignore.includes(c.id) && c.start < end - EPS && clipEnd(c) > start + EPS);
}

/** A new track with a numbered name ("Video 2"), above the others (audio: at the bottom), or at `index`. */
export function addTrack(doc, type, index) {
  const track = makeTrack(type);
  type = track.type;
  const names = new Set(doc.tracks.map((t) => t.name));
  let n = doc.tracks.filter((t) => t.type === type).length + 1;
  while (names.has(`${track.name} ${n}`)) n++;
  track.name = `${track.name} ${n}`;
  if (index != null) doc.tracks.splice(index, 0, track);
  else if (type === 'audio') doc.tracks.push(track);
  else doc.tracks.unshift(track);
  return track;
}

/** A track of `type` with room for [start, end), creating one (above the others of its kind) if needed. */
export function trackWithRoom(doc, type, start, end, preferId, ignore = []) {
  type = trackKind(type);
  const preferred = preferId && trackOf(doc, preferId);
  if (preferred && preferred.type === type && !preferred.locked && !overlaps(doc, preferred.id, start, end, ignore)) return preferred;
  const fits = (t) => t.type === type && !t.main && !t.locked && !overlaps(doc, t.id, start, end, ignore);
  const from = preferred?.type === type ? doc.tracks.indexOf(preferred) : -1;
  if (from >= 0) {
    // the clip stays where it was put in time and goes to the free track nearest the one asked for
    // (visual: the one above first, audio: the one below), not to whichever free track comes first
    const near = doc.tracks
      .map((t, i) => [t, i])
      .filter(([t]) => fits(t))
      .sort((a, b) => Math.abs(a[1] - from) - Math.abs(b[1] - from) || (type === 'audio' ? b[1] - a[1] : a[1] - b[1]))[0];
    if (near) return near[0];
    return addTrack(doc, type, type === 'audio' ? from + 1 : from);
  }
  const free = doc.tracks.find(fits);
  if (free) return free;
  // new visual tracks go on top of their kind, audio tracks at the bottom
  const firstSame = doc.tracks.findIndex((t) => t.type === type);
  return addTrack(doc, type, type === 'audio' ? null : firstSame >= 0 ? firstSame : 0);
}

export function clipFromMedia(media, fields = {}) {
  const kind = media.type === 'lottie' ? 'lottie' : media.type;
  const duration = media.type === 'image' ? 5 : Math.max(0.1, media.duration || 5);
  return makeClip(kind, { mediaId: media.id, duration, name: media.name, fit: 'contain', ...fields });
}

/** Which media can stand in for a clip of this kind (After Effects' "replace layer source"). */
const VISUAL_SOURCES = ['video', 'image', 'gif'];
export function canReplaceWith(clip, media) {
  if (!clip || !media) return false;
  if (clip.kind === 'audio') return media.type === 'audio' || media.type === 'video';
  if (['video', 'image', 'gif', 'placeholder'].includes(clip.kind)) return VISUAL_SOURCES.includes(media.type);
  if (clip.kind === 'lottie') return media.type === 'lottie' || VISUAL_SOURCES.includes(media.type);
  return false;
}

/**
 * Swap the media a clip plays, keeping everything done to it: position, scale, keyframes, effects,
 * masks, mattes, parent, grade, crop, speed and its place in time. Returns false when the media
 * can't go there (a sound onto a picture). `media`: the project's media entry.
 *
 * A clip longer than the new footage is shortened to it (on the magnetic main track the clips
 * after it close up). The clip's name follows the media unless it was renamed.
 */
export function replaceSource(doc, clipId, media, oldMedia = null) {
  const clip = byId(doc, clipId);
  if (!canReplaceWith(clip, media)) return false;
  const renamed = clip.name && clip.name !== (oldMedia?.name ?? clip.name);
  clip.kind = clip.kind === 'audio' ? 'audio' : media.type === 'lottie' ? 'lottie' : media.type;
  clip.mediaId = media.id;
  if (!renamed) clip.name = media.name || clip.name;
  clip.in = 0;
  if (clip.keyframes?.remap) {
    // a time remap belongs to the old footage's timing
    const { remap: _, ...rest } = clip.keyframes;
    clip.keyframes = rest;
  }
  if (clip.kind === 'image') {
    clip.freeze = false;
    return true;
  }
  const len = Number(media.duration) || 0;
  if (len > 0 && !clip.freeze) {
    const fits = durationForSource(clip, len);
    if (fits + EPS < clip.duration) {
      clip.duration = Math.max(0.1, fits);
      const track = trackOf(doc, clip.trackId);
      if (track?.main && doc.settings?.magnetic) compactTrack(doc, track.id);
    }
  }
  return true;
}

/**
 * Give a clip the sound that was made again for it: it stays where it is with everything done to it,
 * and gets the length of the new sound. If it now runs into the next clip it moves to a free track.
 */
export function remakeSound(doc, clipId, media) {
  const clip = byId(doc, clipId);
  const old = doc.media.find((m) => m.id === clip?.mediaId);
  const whole = !clip?.in && (!old?.duration || clip.duration + 0.05 >= durationForSource(clip, old.duration));
  const { in: from = 0, duration } = clip || {};
  if (!replaceSource(doc, clipId, media, old)) return false;
  const full = durationForSource(clip, media.duration);
  if (whole || media.made?.tool === 'voice') clip.duration = full;
  else { // it was cut shorter by hand: keep that part
    clip.in = from < media.duration - 0.05 ? from : 0;
    clip.duration = Math.min(duration, durationForSource(clip, media.duration - clip.in));
  }
  settleClips(doc, [clipId]);
  return true;
}

/**
 * Put a new clip on the timeline. On the magnetic main track it is inserted at the cut nearest
 * `start` and the track is closed up; elsewhere it goes on the requested track if there is room.
 */
export function placeClip(doc, clip, { trackId, start = 0 } = {}) {
  let track = trackId && trackOf(doc, trackId);
  if (track && !fitsTrack(clip.kind, track)) track = null;
  const type = track?.type || trackTypeFor(clip.kind);
  // footage lands on V1; text, stickers, overlays and adjustment layers on the video tracks above it
  if (!track && type === 'video' && MAIN_KINDS.includes(clip.kind)) track = mainTrack(doc);
  clip.start = Math.max(0, start);

  if (track?.main && doc.settings.magnetic) {
    clip.trackId = track.id;
    const siblings = clipsOnTrack(doc, track.id);
    // insert before the first clip whose middle is after `start`
    let insertAt = siblings.findIndex((c) => c.start + c.duration / 2 > start);
    if (insertAt < 0) insertAt = siblings.length;
    clip.start = insertAt < siblings.length ? siblings[insertAt].start - EPS : clipEnd(siblings[siblings.length - 1] || { start: 0, duration: 0 });
    doc.clips.push(clip);
    compactInOrder(doc, track.id, clip.id, insertAt);
    return clip;
  }

  const target = trackWithRoom(doc, type, clip.start, clip.start + clip.duration, track?.id);
  clip.trackId = target.id;
  doc.clips.push(clip);
  return clip;
}

/** Re-lay a magnetic track with `clipId` at position `index`. */
function compactInOrder(doc, trackId, clipId, index) {
  const others = clipsOnTrack(doc, trackId).filter((c) => c.id !== clipId);
  const moved = byId(doc, clipId);
  others.splice(Math.max(0, Math.min(index, others.length)), 0, moved);
  let t = 0;
  for (const c of others) {
    c.start = t;
    t += c.duration;
  }
}

export function addMediaToTimeline(doc, media, opts = {}) {
  return placeClip(doc, clipFromMedia(media, opts.fields), opts);
}

/**
 * Drop moved clips at their new positions. Clips landing on a magnetic track are re-ordered;
 * clips overlapping others on a normal track move to a free track of the same type.
 */
export function settleClips(doc, ids, orig = {}) {
  const moved = ids.map((id) => byId(doc, id)).filter(Boolean);
  const touched = new Set([...moved.map((c) => c.trackId), ...Object.values(orig).map((o) => o.trackId).filter(Boolean)]);
  for (const clip of moved) {
    const track = trackOf(doc, clip.trackId);
    if (track?.main && doc.settings.magnetic) continue;
    if (overlaps(doc, clip.trackId, clip.start, clipEnd(clip), ids)) {
      const t = trackWithRoom(doc, track?.type || trackTypeFor(clip.kind), clip.start, clipEnd(clip), clip.trackId, ids);
      clip.trackId = t.id;
    }
  }
  for (const trackId of touched) {
    const track = trackOf(doc, trackId);
    if (!(track?.main && doc.settings.magnetic)) continue;
    const mine = moved.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);
    if (!mine.length) {
      compactTrack(doc, trackId);
      continue;
    }
    // re-order: the moved clips swap past a neighbour once their leading edge crosses its middle
    // (sorting by start alone needed a whole clip-length of drag, so short drags snapped back)
    const others = clipsOnTrack(doc, trackId).filter((c) => !ids.includes(c.id));
    const first = mine[0];
    const was = orig[first.id];
    const right = was && was.trackId === trackId ? first.start > was.start : false;
    const lead = right ? clipEnd(mine[mine.length - 1]) : first.start;
    const at = others.filter((c) => c.start + c.duration / 2 < lead).length;
    others.splice(at, 0, ...mine);
    let t = 0;
    for (const c of others) {
      c.start = t;
      t += c.duration;
    }
  }
}

/** Trim one edge to `time` (timeline seconds). Ripple shifts the clips after it on the same track. */
export function trimClip(doc, id, edge, time, mediaOf, ripple = false) {
  const clip = byId(doc, id);
  if (!clip) return;
  const media = mediaOf(clip.mediaId);
  const oldEnd = clipEnd(clip);
  const min = 0.05;
  const magnetic = trackOf(doc, clip.trackId)?.main && doc.settings.magnetic;
  // off the magnetic track a trim stops at the neighbouring clips instead of overlapping them
  // (an overlap made settleClips throw the clip onto another track on release)
  const others = magnetic ? [] : doc.clips.filter((c) => c.trackId === clip.trackId && c.id !== id);
  const prevEnd = Math.max(0, ...others.filter((c) => clipEnd(c) <= clip.start + EPS).map(clipEnd));
  const nextStart = Math.min(Infinity, ...others.filter((c) => c.start >= oldEnd - EPS).map((c) => c.start));
  if (edge === 'start') {
    // clamp first, then move the source in-point by exactly what the edge moved, so picture and edge stay in sync
    let newStart = Math.max(prevEnd, Math.min(time, oldEnd - min));
    const sourced = ['video', 'audio', 'compound'].includes(clip.kind) && !clip.freeze;
    if (sourced && newStart < clip.start) {
      // extending: no further back than the source has footage
      const room = clip.reverse ? (media ? media.duration - clip.in - sourceLength(clip) : Infinity) : clip.in;
      newStart = Math.max(newStart, clip.start - Math.max(0, room) / clip.speed);
    }
    if (sourced && !clip.reverse) clip.in = Math.max(0, clip.in + (newStart - clip.start) * clip.speed);
    clip.start = newStart;
    clip.duration = oldEnd - newStart;
    // start trims never move the later clips; the magnetic track is re-packed below
  } else {
    // ripple pushes the later clips along, so only a plain trim stops at the next clip
    const max = Math.min(maxDurationFor(clip, media), ripple ? Infinity : nextStart - clip.start);
    const duration = Math.max(min, Math.min(max, time - clip.start));
    const delta = duration - clip.duration;
    clip.duration = duration;
    if (ripple) shiftAfter(doc, clip.trackId, oldEnd - 1e-3, delta, id);
  }
  const track = trackOf(doc, clip.trackId);
  if (track?.main && doc.settings.magnetic) compactTrack(doc, clip.trackId);
}

/** Move every clip on `trackId` starting at/after `from` by `delta`. */
export function shiftAfter(doc, trackId, from, delta, exceptId) {
  if (!delta) return;
  for (const c of doc.clips) if (c.trackId === trackId && c.id !== exceptId && c.start >= from) c.start = Math.max(0, c.start + delta);
}

/** Cut clips at `time`. With no ids, every unlocked clip under the playhead is cut. */
export function splitAt(doc, time, ids) {
  const locked = new Set(doc.tracks.filter((t) => t.locked).map((t) => t.id));
  const targets = doc.clips.filter(
    (c) => (!ids?.length || ids.includes(c.id)) && !locked.has(c.trackId) && c.start + 0.02 < time && clipEnd(c) - 0.02 > time,
  );
  const created = [];
  for (const clip of targets) {
    const local = time - clip.start;
    const right = structuredClone(clip);
    right.id = uid('c_');
    right.start = time;
    right.duration = clip.duration - local;
    right.transitionIn = null;
    // a pre-comp fitted to this clip: both halves go on showing it at the length it had
    if (fitsComp(clip) && !clip.whole) {
      clip.whole = right.whole = clip.duration;
      clip.in = 0;
    }
    if (['video', 'audio', 'compound'].includes(clip.kind) && !clip.freeze && !clip.ramp) {
      if (clip.reverse) {
        // reversed: the left part plays the end of the source range
        const len = sourceLength(clip);
        const leftLen = local * clip.speed;
        right.in = clip.in;
        clip.in = clip.in + (len - leftLen);
      } else right.in = clip.in + local * clip.speed;
    } else if (clip.ramp) {
      right.ramp = null;
      right.in = valueSource(clip, local);
      clip.ramp = null;
    }
    // keyframes are split between the halves
    const kfLeft = {};
    const kfRight = {};
    keyOnPath(clip, 'x', local, 'linear'); // a cut through a curved path keeps its line
    for (const [key, frames] of Object.entries(clip.keyframes || {})) {
      const v = valueAt(clip, key, local);
      const on = frames.find((f) => hasHandle(f) && Math.abs(f.t - local) < 1e-4);
      kfLeft[key] = [...frames.filter((f) => f.t < local && f !== on), { t: local, v, ease: 'linear', ...(on ? { si: on.si, asp: on.asp } : {}) }];
      kfRight[key] = [{ t: 0, v, ease: on?.ease ?? 'linear', ...(on ? { so: on.so, asp: on.asp } : {}) }, ...frames.filter((f) => f.t > local && f !== on).map((f) => ({ ...f, t: f.t - local }))];
    }
    clip.keyframes = kfLeft;
    right.keyframes = kfRight;
    shiftPaint(right, -local);
    // each half keeps the markers that are on it
    if (clip.markers) {
      right.markers = clip.markers.filter((m) => m.t >= local - 1e-4).map((m) => ({ ...m, t: Math.max(0, m.t - local) }));
      clip.markers = clip.markers.filter((m) => m.t < local - 1e-4);
    }
    if (clip.kind === 'motion' && clip.motion) {
      // the second half carries on where the first stopped, instead of starting over
      const len = clip.motion.len || clip.duration;
      right.motion = { ...right.motion, t0: (clip.motion.t0 || 0) + local, len };
      clip.motion = { ...clip.motion, len };
    }
    if (clip.kind === 'text' || clip.kind === 'sticker') {
      right.text && (right.text.anim = { ...right.text.anim, in: 'none' });
      clip.text && (clip.text.anim = { ...clip.text.anim, out: 'none' });
    }
    if (clip.moves) {
      // it comes in once and leaves once; a loop and a moment go on where they were
      const { in: into, out, loop, hit } = clip.moves, len = loop?.len || clip.duration;
      const round = hit?.every ? (hit.dur ?? moveOf('hit', hit.id)?.dur ?? 0.6) + hit.every : 0, wait = (hit?.delay || 0) - local;
      setMoves(right, { out, loop: loop && { ...loop, len, t0: (loop.t0 || 0) + local }, hit: hit && (wait >= 0 || round) ? { ...hit, delay: wait >= 0 ? wait : round - (-wait % round) } : null });
      setMoves(clip, { in: into, loop: loop && { ...loop, len }, hit });
    }
    right.audio = { ...right.audio, fadeIn: 0 };
    clip.audio = { ...clip.audio, fadeOut: 0 };
    // fades and end transitions stay at the outer ends of the two halves
    right.fade = { in: 0, out: clip.fade?.out || 0 };
    clip.fade = { in: clip.fade?.in || 0, out: 0 };
    right.transitionOut = clip.transitionOut || null;
    clip.transitionOut = null;
    clip.duration = local;
    doc.clips.push(right);
    created.push(right.id);
  }
  return created;
}

const setMoves = (clip, moves) => {
  clip.moves = Object.fromEntries(Object.entries(moves).filter(([, m]) => m));
  if (!Object.keys(clip.moves).length) delete clip.moves;
};

/** Paint strokes appear at a time of their own in the layer: move them when its in point moves. */
export function shiftPaint(clip, dt) {
  if (clip.paint?.strokes) clip.paint = { ...clip.paint, strokes: clip.paint.strokes.map((s) => ({ ...s, t0: (s.t0 || 0) + dt })) };
}

function valueSource(clip, local) {
  // source time at a local position for ramped clips (sourceTimeAt without importing a cycle)
  const ratio = local / clip.duration;
  return clip.in + sourceLength(clip) * ratio;
}

export function deleteClips(doc, ids, ripple = false) {
  const set = new Set(ids);
  const removed = doc.clips.filter((c) => set.has(c.id));
  doc.clips = doc.clips.filter((c) => !set.has(c.id));
  const tracks = new Set(removed.map((c) => c.trackId));
  if (ripple) {
    // close each removed range on its own track, latest first
    for (const c of removed.sort((a, b) => b.start - a.start)) shiftAfter(doc, c.trackId, clipEnd(c) - 1e-3, -c.duration);
  }
  for (const id of tracks) if (trackOf(doc, id)?.main && doc.settings.magnetic) compactTrack(doc, id);
}

/** Copied layers keep their links to each other (parent, matte, a limb's controller). `ids`: old id -> new id. */
export function relinkCopies(doc, ids) {
  const swap = (id) => ids.get(id) || id;
  for (const id of ids.values()) {
    const c = byId(doc, id);
    if (c?.parentId) c.parentId = swap(c.parentId);
    if (c?.matte) c.matte = { ...c.matte, id: swap(c.matte.id) };
    if (c?.ik) c.ik = { ...c.ik, target: swap(c.ik.target) };
    if (c?.flow?.order) c.flow = { ...c.flow, order: c.flow.order.map(swap) };
    if (c?.controls) c.controls = c.controls.map((x) => (x.type === 'layer' ? { ...x, value: swap(x.value) } : x));
  }
}

/** Paste copied clips at `time`, keeping their relative timing and track types. */
export function pasteClips(doc, clips, time) {
  if (!clips?.length) return [];
  const minStart = Math.min(...clips.map((c) => c.start));
  const groupMap = {};
  const ids = [];
  for (const src of clips) {
    const clip = structuredClone(src);
    clip.id = uid('c_');
    if (clip.groupId) clip.groupId = groupMap[clip.groupId] ||= uid('g_');
    const start = time + (src.start - minStart);
    const track = trackOf(doc, src.trackId);
    placeClip(doc, clip, { trackId: track && !track.locked ? track.id : null, start });
    ids.push(clip.id);
  }
  relinkCopies(doc, new Map(clips.map((c, i) => [c.id, ids[i]])));
  return ids;
}

export function duplicateClips(doc, ids) {
  const clips = ids.map((id) => byId(doc, id)).filter(Boolean);
  if (!clips.length) return [];
  const end = Math.max(...clips.map(clipEnd));
  return pasteClips(doc, clips, end);
}

/**
 * Alt + drag: copies of `ids` stay exactly where the clips are (same track, same time), so the
 * drag goes on moving the originals and the copies are what is left behind. Groups are copied as
 * new groups. The copies overlap the originals until `settleClips` / `liftAbove` sorts that out.
 * Returns the copies' ids.
 */
export function cloneInPlace(doc, ids) {
  const groupMap = {};
  const out = [];
  for (const id of ids) {
    const src = byId(doc, id);
    if (!src) continue;
    const clip = structuredClone(src);
    clip.id = uid('c_');
    if (clip.groupId) clip.groupId = groupMap[clip.groupId] ||= uid('g_');
    // just before the original in the list, so it draws under it on the same track
    doc.clips.splice(doc.clips.indexOf(src), 0, clip);
    out.push(clip.id);
  }
  return out;
}

/**
 * Put each clip on the nearest free track above its own (a new track right above it if none is
 * free), keeping its time. Used after cloneInPlace on the canvas: the dragged layer draws on top.
 */
export function liftAbove(doc, ids) {
  const clips = ids.map((id) => byId(doc, id)).filter(Boolean).sort((a, b) => doc.tracks.findIndex((t) => t.id === a.trackId) - doc.tracks.findIndex((t) => t.id === b.trackId));
  for (const clip of clips) {
    const from = doc.tracks.findIndex((t) => t.id === clip.trackId);
    const track = doc.tracks[from];
    if (!track) continue;
    const type = track.type;
    let target = null;
    for (let i = from - 1; i >= 0; i--) {
      const t = doc.tracks[i];
      if (t.type === type && !t.main && !t.locked && !overlaps(doc, t.id, clip.start, clipEnd(clip), [clip.id])) {
        target = t;
        break;
      }
    }
    clip.trackId = (target || addTrack(doc, type, from)).id;
  }
}

export function groupClips(doc, ids) {
  if (ids.length < 2) return;
  const g = uid('g_');
  for (const id of ids) byId(doc, id) && (byId(doc, id).groupId = g);
}

export function ungroupClips(doc, ids) {
  for (const id of ids) {
    const c = byId(doc, id);
    if (!c?.groupId) continue;
    const g = c.groupId;
    for (const other of doc.clips) if (other.groupId === g) other.groupId = null;
  }
}

/** Collapse clips into one compound clip that renders them as a nested timeline. */
/**
 * opts.frame / opts.ref: a composition smaller than the frame (pixels of the window on a canvas of
 * ref.w × ref.h; see compFrame in comps.js). opts.keepTiming: the composition starts where the
 * timeline does (After Effects with "adjust duration to the selected layers" off), so its layers
 * keep their times inside it.
 */
export function makeCompound(doc, ids, name, opts = {}) {
  const clips = ids.map((id) => byId(doc, id)).filter(Boolean);
  if (!clips.length) return null;
  const start = opts.keepTiming ? 0 : Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map(clipEnd));
  const trackIds = [...new Set(clips.map((c) => c.trackId))];
  const tracks = doc.tracks.filter((t) => trackIds.includes(t.id)).map((t) => ({ ...t, main: false }));
  // links to layers left outside the new composition can't follow along
  const inside = new Set(ids);
  const nested = {
    duration: end - start,
    tracks,
    clips: clips.map((c) => ({
      ...structuredClone(c), start: c.start - start, groupId: null,
      parentId: inside.has(c.parentId) ? c.parentId : null,
      matte: c.matte && inside.has(c.matte.id) ? c.matte : null,
      ...(c.ik ? { ik: inside.has(c.ik.target) && inside.has(c.parentId) ? c.ik : null } : {}),
    })),
  };
  const onMain = clips.some((c) => trackOf(doc, c.trackId)?.main);
  doc.clips = doc.clips.filter((c) => !ids.includes(c.id));
  if (onMain && doc.settings.magnetic) compactTrack(doc, mainTrack(doc).id);
  const frame = fitFrame(opts.frame, opts.ref);
  if (frame) Object.assign(nested, { frame, ref: { w: opts.ref.w, h: opts.ref.h } });
  const compound = makeClip('compound', { name: name || 'Pre-comp', duration: end - start, nested, box: compBox(nested) });
  if (onMain) placeClip(doc, compound, { trackId: mainTrack(doc).id, start });
  else {
    compound.start = start;
    compound.trackId = trackWithRoom(doc, 'video', start, end).id;
    doc.clips.push(compound);
  }
  return compound.id;
}

/** Undo a compound clip: put its clips back on (new) tracks. */
export function breakCompound(doc, id) {
  const compound = byId(doc, id);
  if (!compound?.nested) return [];
  doc.clips = doc.clips.filter((c) => c.id !== id);
  const ids = [];
  const trackMap = {};
  for (const clip of compound.nested.clips) {
    const t = compound.nested.tracks.find((x) => x.id === clip.trackId);
    const c = structuredClone(clip);
    c.id = uid('c_');
    c.start = compound.start + clip.start;
    const existing = trackMap[clip.trackId];
    const track = existing && !overlaps(doc, existing, c.start, clipEnd(c)) ? trackOf(doc, existing) : trackWithRoom(doc, t?.type || trackTypeFor(c.kind), c.start, clipEnd(c));
    trackMap[clip.trackId] = track.id;
    c.trackId = track.id;
    doc.clips.push(c);
    ids.push(c.id);
  }
  relinkCopies(doc, new Map(compound.nested.clips.map((c, i) => [c.id, ids[i]])));
  return ids;
}

/** Insert a freeze frame of the frame at `time` and push the rest of the track along. */
export function freezeFrame(doc, id, time, length = 2) {
  const clip = byId(doc, id);
  if (!clip || clip.kind !== 'video' || time <= clip.start || time >= clipEnd(clip)) return null;
  const [rightId] = splitAt(doc, time, [id]);
  const right = byId(doc, rightId);
  shiftAfter(doc, clip.trackId, time - 1e-3, length);
  const freeze = structuredClone(right);
  freeze.id = uid('c_');
  freeze.start = time;
  freeze.duration = length;
  freeze.freeze = true;
  freeze.ramp = null;
  freeze.keyframes = {};
  freeze.audio = { ...freeze.audio, volume: 0 };
  freeze.name = 'Freeze frame';
  freeze.in = right.reverse ? right.in + sourceLength(right) : right.in;
  doc.clips.push(freeze);
  return freeze.id;
}

/** Move a video clip's sound onto its own audio clip (the video is muted). */
export function detachAudio(doc, id) {
  const clip = byId(doc, id);
  if (!clip || clip.kind !== 'video' || clip.audioDetached) return null;
  const audio = makeClip('audio', {
    mediaId: clip.mediaId, start: clip.start, duration: clip.duration, in: clip.in, speed: clip.speed,
    reverse: clip.reverse, ramp: clip.ramp, name: `${clip.name || 'Audio'} (audio)`, audio: structuredClone(clip.audio),
    keyframes: clip.keyframes.volume ? { volume: structuredClone(clip.keyframes.volume) } : {},
  });
  audio.trackId = trackWithRoom(doc, 'audio', audio.start, clipEnd(audio)).id;
  doc.clips.push(audio);
  clip.audioDetached = true;
  clip.audio.volume = 0;
  delete clip.keyframes.volume;
  if (clip.groupId == null) groupClips(doc, [clip.id, audio.id]);
  return audio.id;
}


/** The clip right before / after `clip` on its track (touching), if any. */
export function neighbours(doc, clip) {
  const same = doc.clips.filter((c) => c.trackId === clip.trackId && c.id !== clip.id);
  return {
    prev: same.find((c) => Math.abs(clipEnd(c) - clip.start) < 0.05) || null,
    next: same.find((c) => Math.abs(c.start - clipEnd(clip)) < 0.05) || null,
  };
}

/**
 * Put a transition on a clip's start ('in') or end ('out'). Where another clip touches that
 * side it becomes a cut transition between the two (stored as the later clip's transitionIn);
 * otherwise it plays against nothing (e.g. a fade from / to black). type null removes it.
 */
export function setTransition(doc, clipId, side, type, duration = 0.5) {
  const clip = doc.clips.find((c) => c.id === clipId);
  if (!clip) return null;
  const { prev, next } = neighbours(doc, clip);
  if (side === 'out' && next) return setTransition(doc, next.id, 'in', type, duration);
  // changing the type or length keeps the transition's other options (ease, intensity, alignment…)
  if (side === 'in') {
    const max = prev ? Math.min(clip.duration, prev.duration) : clip.duration;
    clip.transitionIn = type ? { ...(clip.transitionIn || {}), type, duration: Math.max(0.1, Math.min(duration, max * (prev ? 1 : 0.5))) } : null;
    return clip.id;
  }
  clip.transitionOut = type ? { ...(clip.transitionOut || {}), type, duration: Math.max(0.1, Math.min(duration, clip.duration * 0.5)) } : null;
  return clip.id;
}

/** Change a transition's options ({ ease, intensity, direction, at, color }) at a clip's start or end. */
export function setTransitionOptions(doc, clipId, side, changes) {
  const clip = doc.clips.find((c) => c.id === clipId);
  if (!clip) return;
  const { next } = neighbours(doc, clip);
  const owner = side === 'out' && next ? next : clip;
  const key = side === 'out' && !next ? 'transitionOut' : 'transitionIn';
  if (owner[key]) owner[key] = { ...owner[key], ...changes };
}

/** Give every cut between touching clips the same transition. */
export function transitionAll(doc, type, duration) {
  for (const track of doc.tracks) {
    if (track.type === 'audio') continue;
    // cuts between footage only: titles, stickers and adjustment layers keep their own animations
    const clips = clipsOnTrack(doc, track.id).filter((c) => MAIN_KINDS.includes(c.kind) || c.kind === 'overlay');
    for (let i = 1; i < clips.length; i++) {
      if (Math.abs(clips[i].start - clipEnd(clips[i - 1])) < 0.05) {
        clips[i].transitionIn = type ? { type, duration: Math.min(duration, clips[i].duration / 2, clips[i - 1].duration / 2) } : null;
      }
    }
  }
}

/** Split-screen layouts as cells (frame fractions). */
export const SPLIT_LAYOUTS = {
  'side-by-side': [[0, 0, 0.5, 1], [0.5, 0, 0.5, 1]],
  stacked: [[0, 0, 1, 0.5], [0, 0.5, 1, 0.5]],
  'three-columns': [[0, 0, 1 / 3, 1], [1 / 3, 0, 1 / 3, 1], [2 / 3, 0, 1 / 3, 1]],
  'three-rows': [[0, 0, 1, 1 / 3], [0, 1 / 3, 1, 1 / 3], [0, 2 / 3, 1, 1 / 3]],
  'big-left': [[0, 0, 0.66, 1], [0.66, 0, 0.34, 0.5], [0.66, 0.5, 0.34, 0.5]],
  grid: [[0, 0, 0.5, 0.5], [0.5, 0, 0.5, 0.5], [0, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0.5]],
  pip: [[0, 0, 1, 1], [0.62, 0.62, 0.34, 0.34]],
};

export function applySplitLayout(doc, ids, layout) {
  const cells = SPLIT_LAYOUTS[layout];
  if (!cells) return;
  const clips = ids.map((id) => byId(doc, id)).filter((c) => c && ['video', 'image', 'gif', 'placeholder'].includes(c.kind));
  const start = Math.min(...clips.map((c) => c.start));
  const end = Math.max(...clips.map(clipEnd));
  clips.slice(0, cells.length).forEach((clip, i) => {
    const [x, y, w, h] = cells[i];
    clip.box = { x, y, w, h };
    clip.fit = layout === 'pip' && i === 1 ? 'contain' : 'cover';
    clip.transform = { ...clip.transform, x: 0, y: 0, scale: 1, rotation: 0 };
    delete clip.transform.scaleY;
    if (i > 0) {
      // stack the others above the first one, at the same time range
      const track = trackWithRoom(doc, 'video', start, end, null, [clip.id]);
      clip.trackId = track.id;
      clip.start = start;
    }
  });
}

/** Set an animatable property: updates / adds the keyframe at the playhead when the property is animated. */
export function setAnimated(doc, id, key, value, localT) {
  const clip = propClip(doc, id);
  if (!clip) return;
  // "scale" on a clip with its own Y scale: both axes, in proportion
  if (key === 'scale' && scaleSplit(clip)) return setScale(doc, id, 'x', value, localT, true);
  if (key === 'scaleY') splitScale(clip);
  writeAnimated(clip, key, value, localT);
}

/**
 * Set one axis of the scale ('x' | 'y') at the playhead. linked: the other axis changes by the same
 * factor, so the proportions stay (the chain icon); otherwise it keeps its value.
 */
export function setScale(doc, id, axis, value, localT, linked) {
  const clip = propClip(doc, id);
  if (!clip) return;
  const t = Math.max(0, Math.min(clip.duration, localT));
  const now = { x: rawValueAt(clip, 'scale', t), y: rawValueAt(clip, 'scaleY', t) };
  const other = axis === 'x' ? 'y' : 'x';
  // linked and uneven: never quite 0, or the proportions would be gone for good
  if (linked && !value && Math.abs(now.x - now.y) > 1e-9) value = 1e-4;
  const next = { ...now, [axis]: value };
  if (linked) next[other] = Math.abs(now.x - now.y) < 1e-9 ? value : now[axis] ? now[other] * (value / now[axis]) : now[other];
  setScaleXY(doc, id, next.x, next.y, localT);
}

/** Set both axes of the scale at the playhead. A clip that is scaled evenly stays a one-value clip. */
export function setScaleXY(doc, id, x, y, localT) {
  const clip = propClip(doc, id);
  if (!clip) return;
  if (!scaleSplit(clip) && Math.abs(x - y) < 1e-9) return writeAnimated(clip, 'scale', x, localT);
  splitScale(clip);
  writeAnimated(clip, 'scale', x, localT);
  writeAnimated(clip, 'scaleY', y, localT);
}

/** The chain icon of the scale: on = both axes change together. even: also give Y the scale of X. */
export function linkScale(clip, on, even = false) {
  if (!clip) return;
  if (on) delete clip.scaleLink;
  else clip.scaleLink = false;
  const same = () => (clip.transform.scaleY ?? clip.transform.scale) === clip.transform.scale && JSON.stringify(clip.keyframes?.scaleY || []) === JSON.stringify(clip.keyframes?.scale || []);
  if (even || (on && same())) joinScale(clip);
}

function writeAnimated(clip, key, value, localT) {
  const frames = clip.keyframes[key];
  if (frames?.length) {
    const t = Math.max(0, Math.min(clip.duration, localT));
    const existing = frames.find((f) => Math.abs(f.t - t) < 1 / 60);
    if (existing) existing.v = value;
    else if (keyOnPath(clip, key, t, 'easeInOut')) clip.keyframes[key].find((f) => f.t === t).v = value;
    else {
      frames.push({ t, v: value, ease: newEase(clip, key, 'easeInOut') });
      frames.sort((a, b) => a.t - b.t);
    }
  } else setBaseValue(clip, key, value);
}

/** Change the words of a text layer: at the playhead's keyframe when its Source Text is animated. */
export function setWords(clip, words, localT) {
  if (clip.keyframes?.['text.content']?.length) writeAnimated(clip, 'text.content', words, localT);
  else clip.text.content = words;
}

/** Add a keyframe at the playhead holding the current value, or remove it if one is there. */
export function toggleKeyframe(doc, id, key, localT) {
  const clip = propClip(doc, id);
  if (!clip) return;
  // the two axes of an uneven scale are one property: keyed together
  if (key === 'scale' && scaleSplit(clip)) {
    const t = Math.max(0, Math.min(clip.duration, localT));
    const at = (k) => !!clip.keyframes[k]?.some((f) => Math.abs(f.t - t) < 1 / 60);
    if (at('scale') === at('scaleY')) toggleKeyframe(doc, id, 'scaleY', localT);
  }
  const t = Math.max(0, Math.min(clip.duration, localT));
  const frames = (clip.keyframes[key] ||= []);
  const at = frames.findIndex((f) => Math.abs(f.t - t) < 1 / 60);
  if (at >= 0) {
    // a keyframe of a curved path goes whole: with only one axis left the line would fall apart
    const twin = hasHandle(frames[at]) && (key === 'x' ? 'y' : 'x');
    frames.splice(at, 1);
    if (!frames.length) delete clip.keyframes[key];
    if (twin && clip.keyframes[twin]) {
      clip.keyframes[twin] = clip.keyframes[twin].filter((f) => Math.abs(f.t - t) >= 1 / 60);
      if (!clip.keyframes[twin].length) delete clip.keyframes[twin];
    }
  } else if (!keyOnPath(clip, key, t, 'easeInOut')) {
    frames.push({ t, v: valueAt(clip, key, t), ease: newEase(clip, key, 'easeInOut') });
    frames.sort((a, b) => a.t - b.t);
  }
}

export function pasteKeyframes(doc, id, keyframes, offset = 0) {
  const clip = propClip(doc, id);
  if (!clip || !keyframes) return;
  for (const [key, frames] of Object.entries(keyframes)) {
    clip.keyframes[key] = frames
      .map((f) => ({ ...f, t: f.t + offset }))
      .filter((f) => f.t >= 0 && f.t <= clip.duration + 1e-3);
    if (!clip.keyframes[key].length) delete clip.keyframes[key];
  }
}

export function setSpeed(doc, id, speed, mediaOf) {
  const clip = propClip(doc, id);
  if (!clip) return;
  const srcLen = sourceLength(clip);
  clip.speed = Math.max(0.1, Math.min(100, speed));
  if (!clip.freeze) clip.duration = Math.max(0.05, durationForSource(clip, srcLen));
  const max = maxDurationFor(clip, mediaOf(clip.mediaId));
  clip.duration = Math.min(clip.duration, max);
  if (trackOf(doc, clip.trackId)?.main && doc.settings.magnetic) compactTrack(doc, clip.trackId);
}

export function setRamp(doc, id, ramp) {
  const clip = propClip(doc, id);
  if (!clip) return;
  const srcLen = sourceLength(clip);
  clip.ramp = ramp;
  clip.duration = Math.max(0.05, durationForSource(clip, srcLen));
  if (trackOf(doc, clip.trackId)?.main && doc.settings.magnetic) compactTrack(doc, clip.trackId);
}

/** Remove time ranges [start, end) (timeline seconds) from every clip, closing the gaps. */
export function cutRanges(doc, ranges) {
  // ranges that touch are one range: cutting the second on its own would take out what moved there
  const joined = [];
  for (const [a, b] of [...ranges].sort((x, y) => x[0] - y[0])) {
    const last = joined[joined.length - 1];
    if (last && a <= last[1] + 1e-3) last[1] = Math.max(last[1], b);
    else joined.push([a, b]);
  }
  const sorted = joined.reverse();
  for (const [a, b] of sorted) {
    if (b - a < 0.02) continue;
    splitAt(doc, a);
    splitAt(doc, b);
    const inside = doc.clips.filter((c) => c.start >= a - 1e-3 && clipEnd(c) <= b + 1e-3).map((c) => c.id);
    doc.clips = doc.clips.filter((c) => !inside.includes(c.id));
    for (const c of doc.clips) if (c.start >= b - 1e-3) c.start = Math.max(0, c.start - (b - a));
    for (const m of doc.markers) if (m.time >= b) m.time -= b - a;
    shiftSubtitles(doc, a, b);
  }
  for (const t of doc.tracks) if (t.main && doc.settings.magnetic) compactTrack(doc, t.id);
}

/**
 * Keep timeline-placed captions (imported SRT/VTT) in sync after [a, b) was cut out.
 * Captions tied to a video need nothing: they follow that video's clips.
 */
function shiftSubtitles(doc, a, b) {
  const cap = doc.captions;
  if (!cap || cap.mediaId || !cap.segments?.length) return;
  const d = b - a;
  const map = (t) => (t < a ? t : t >= b ? t - d : a);
  const segments = cap.segments.flatMap((s) => {
    const words = (s.words || []).filter((w) => !(w.start >= a - 1e-3 && w.end <= b + 1e-3)).map((w) => ({ ...w, start: map(w.start), end: map(w.end) }));
    if (!words.length) return [];
    return [{ ...s, start: words[0].start, end: words[words.length - 1].end, words, text: words.map((w) => w.word).join(' ') }];
  });
  doc.captions = { ...cap, segments };
}

export function moveTrack(doc, id, dir) {
  const i = doc.tracks.findIndex((t) => t.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= doc.tracks.length) return;
  [doc.tracks[i], doc.tracks[j]] = [doc.tracks[j], doc.tracks[i]];
}

export function removeTrack(doc, id) {
  const track = trackOf(doc, id);
  if (!track || track.main) return;
  doc.tracks = doc.tracks.filter((t) => t.id !== id);
  doc.clips = doc.clips.filter((c) => c.trackId !== id);
}

export { groupOf, linkedOf };
