/*
 * The stacking order of layers. Both editors read one document: the layer order is the track order
 * (top track = top layer), and layers that share a track are listed by time, the earliest on top.
 * So a layer may only share a track with layers that start after it ends, or the list would show
 * another order than the one that was asked for. Everything here keeps to that rule, and leaves
 * the layers that were not moved on the tracks they already had.
 */
import * as ops from '../ops';
import { clipEnd } from '../model';

const EPS = 1e-4;
const byId = (cd, id) => cd.clips.find((c) => c.id === id);
const isAudio = (c) => c.kind === 'audio';
// what a track does to the layers on it: layers only join or leave tracks that treat them the same
const FLAGS = ['hidden', 'locked', 'muted', 'solo', 'audioSolo'];
const alike = (a, b) => FLAGS.every((k) => !!a?.[k] === !!b?.[k]);

/** Every layer of a composition, top first, numbered like After Effects (1 = top). */
export function layersOf(comp) {
  const out = [];
  for (const track of comp.tracks) {
    const onTrack = comp.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    for (const clip of onTrack) out.push({ clip, track, index: out.length + 1 });
  }
  return out;
}

/** Layer ids, top first: the picture layers, or the audio layers. */
export const layerOrder = (cd, audio = false) => layersOf(cd).filter((l) => isAudio(l.clip) === audio).map((l) => l.clip.id);

const clashing = (clips) => clips.some((a, i) => clips.some((b, j) => j > i && a.trackId === b.trackId && a.start < clipEnd(b) - EPS && clipEnd(a) > b.start + EPS));

/**
 * Put the layers in the order given (top first; picture layers or audio layers, not both). `moved`:
 * the layers the user moved, which go to other tracks first so the rest can stay. Tracks this
 * empties are removed. Returns true when a layer had to leave a magnetic main track that still
 * holds others: Magnetic is turned off then, or the footage left there would slide together.
 */
export function restack(cd, orderIds, moved = []) {
  const clips = orderIds.map((id) => byId(cd, id)).filter(Boolean);
  if (!clips.length) return false;
  const audio = isAudio(clips[0]);
  const type = audio ? 'audio' : 'video';
  const now = layerOrder(cd, audio);
  if (now.length === clips.length && now.every((id, i) => id === clips[i].id) && !clashing(clips)) return false;

  const trackOf = (id) => cd.tracks.find((t) => t.id === id);
  const main = cd.tracks.find((t) => t.main);
  const onMain = clips.filter((c) => main && c.trackId === main.id);
  const used = new Set(clips.map((c) => c.trackId));
  const rank = new Map(cd.tracks.map((t, i) => [t.id, -i])); // higher = further up, before any change
  const movedIds = new Set(moved);
  let cur = null, top = -Infinity, from = 0; // the track being filled, how far up we are, its earliest start
  const above = () => (cur ? cd.tracks.indexOf(cur) : cd.tracks.findLastIndex((t) => t.type === type) + 1);

  for (const c of [...clips].reverse()) {
    const own = trackOf(c.trackId);
    const before = cur && clipEnd(c) <= from + EPS;
    let to;
    if (own && !movedIds.has(c.id) && rank.get(own.id) > top) {
      to = own;
      top = rank.get(own.id);
    } else if (before && (own === cur || (!cur.main && (!own || alike(own, cur))))) to = cur;
    else if (own && !own.main && own !== cur && cd.clips.filter((x) => x.trackId === own.id).length === 1) {
      // alone on its track: the track moves with it (and keeps its name)
      cd.tracks.splice(cd.tracks.indexOf(own), 1);
      cd.tracks.splice(above(), 0, own);
      rank.set(own.id, -Infinity);
      to = own;
    } else {
      to = ops.addTrack(cd, type, above());
      if (own) for (const k of FLAGS) to[k] = own[k];
    }
    c.trackId = to.id;
    cur = to;
    from = c.start;
  }
  const kept = new Set(cd.clips.map((c) => c.trackId));
  cd.tracks = cd.tracks.filter((t) => t.main || !used.has(t.id) || kept.has(t.id));

  const left = onMain.filter((c) => c.trackId !== main.id).length;
  if (!cd.settings.magnetic || !left || left === onMain.length) return false;
  cd.settings.magnetic = false;
  return true;
}

/** Move layers (as a block, in their own order) to just above `beforeId`, or to the bottom (null). Returns as restack. */
export function moveInOrder(cd, ids, beforeId = null) {
  let off = false;
  for (const audio of [false, true]) {
    const all = layerOrder(cd, audio);
    const picked = all.filter((id) => ids.includes(id));
    if (!picked.length) continue;
    const rest = all.filter((id) => !picked.includes(id));
    // dropped above a layer that moves too: above the next one that stays
    const at = all.indexOf(beforeId);
    const anchor = at < 0 ? null : all.slice(at).find((id) => rest.includes(id));
    const target = beforeId && byId(cd, beforeId);
    // audio dropped over the picture layers goes to the top of the audio ones
    const index = anchor ? rest.indexOf(anchor) : audio && target && !isAudio(target) ? 0 : rest.length;
    rest.splice(index, 0, ...picked);
    off = restack(cd, rest, picked) || off;
  }
  return off;
}

/** Arrange: 'up' | 'down' one step, or to the 'top' | 'bottom'. Returns as restack. */
export function stepInOrder(cd, ids, dir) {
  let off = false;
  for (const audio of [false, true]) {
    const order = layerOrder(cd, audio);
    const picked = order.filter((id) => ids.includes(id));
    if (!picked.length) continue;
    const rest = order.filter((id) => !picked.includes(id));
    let next = order;
    if (dir === 'top') next = [...picked, ...rest];
    else if (dir === 'bottom') next = [...rest, ...picked];
    else {
      const list = dir === 'up' ? order : order.reverse();
      for (let i = 1; i < list.length; i++) if (picked.includes(list[i]) && !picked.includes(list[i - 1])) [list[i - 1], list[i]] = [list[i], list[i - 1]];
      next = dir === 'up' ? list : list.reverse();
    }
    off = restack(cd, next, picked) || off;
  }
  return off;
}

/** Run an edit that changes the layers' times, then put back the stacking order it would have changed. */
export function keepOrder(cd, ids, fn) {
  const orders = [layerOrder(cd), layerOrder(cd, true)];
  const out = fn();
  for (const order of orders) restack(cd, order, ids);
  return out;
}

/** After layers are deleted: the tracks they leave empty go too (Basic mode keeps its first few). */
export function dropEmptyTracks(cd, trackIds) {
  for (const id of trackIds) {
    const track = cd.tracks.find((t) => t.id === id);
    if (!track || track.main || track.locked || cd.clips.some((c) => c.trackId === id)) continue;
    if (cd.tracks.filter((t) => t.type === track.type).length > (track.type === 'audio' ? 1 : 3)) cd.tracks = cd.tracks.filter((t) => t.id !== id);
  }
}

// "Shape 1" -> "Shape 2", the first free number
function nextName(cd, name) {
  const base = name.replace(/\s+\d+$/, '');
  const names = new Set(cd.clips.map((c) => c.name));
  let n = 2;
  while (names.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** Duplicate layers like After Effects: at the same time, each copy right above its original. Returns the new ids. */
export function duplicateLayers(cd, ids) {
  const order = layersOf(cd).map((l) => l.clip.id);
  const sources = order.filter((id) => ids.includes(id));
  const start = new Map(order.map((id) => [id, byId(cd, id).start]));
  const orders = [layerOrder(cd), layerOrder(cd, true)];
  const copies = ops.cloneInPlace(cd, sources);
  const map = new Map(sources.map((id, i) => [id, copies[i]]));
  ops.relinkCopies(cd, map);
  for (const [id, copyId] of map) {
    const src = byId(cd, id), copy = byId(cd, copyId);
    // a cut transition joins two clips that touch: the copy has no such neighbour
    const cut = cd.clips.some((c) => c !== copy && c.id !== id && c.trackId === src.trackId && Math.abs(clipEnd(c) - src.start) < 1e-3);
    if (cut) copy.transitionIn = null;
    copy.trackId = null;
    if (copy.name && copy.kind !== 'compound' && !copy.mediaId) copy.name = nextName(cd, copy.name);
    copy.start = start.get(id);
  }
  for (const list of orders) restack(cd, list.flatMap((id) => (map.has(id) ? [map.get(id), id] : [id])), copies);
  return copies;
}
