/*
 * Three-way merge of a project: what the user did in the editor and what an AI assistant (or
 * another device) saved, both made from the same older version. Runs in the editor.
 *
 *   - clips, tracks, media, markers, effects… (lists of things with an id) are matched by id, so
 *     two people changing different clips, or different settings of one clip, both keep their work
 *   - the same setting changed on both sides: `mine` (the user in front of the screen) wins
 *   - deleted on one side: gone, unless the user changed it meanwhile
 *   - keyframes and other plain lists are one value: they are never mixed
 */
import { clipEnd, compactTrack } from './model.js';
import { overlaps, trackWithRoom } from './ops.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hasIds = (list) => Array.isArray(list) && list.every((x) => isObj(x) && x.id != null);

export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  // a field that is missing and one that is undefined are the same (JSON drops undefined)
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const k of keys) if (!same(a[k], b[k])) return false;
  return true;
}

function mergeValue(base, mine, theirs) {
  if (same(mine, theirs) || same(base, theirs)) return mine;
  if (same(base, mine)) return theirs;
  if (isObj(mine) && isObj(theirs)) return mergeObject(isObj(base) ? base : {}, mine, theirs);
  if (hasIds(mine) && hasIds(theirs) && (base == null || hasIds(base))) return mergeList(base || [], mine, theirs);
  return mine;
}

function mergeObject(base, mine, theirs) {
  const out = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(theirs)])) {
    const v = mergeValue(base[k], mine[k], theirs[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function mergeList(base, mine, theirs) {
  const at = (list) => new Map(list.map((x) => [x.id, x]));
  const b = at(base), m = at(mine), t = at(theirs);
  const merged = new Map();
  for (const id of new Set([...m.keys(), ...t.keys()])) {
    const was = b.get(id), a = m.get(id), z = t.get(id);
    if (a && z) merged.set(id, mergeValue(was, a, z));
    else if (a) {
      // they deleted it: gone, unless it is new here or was changed here
      if (!was || !same(was, a)) merged.set(id, a);
    } else if (!was) merged.set(id, z); // new on their side; one the user deleted stays deleted
  }
  // the order: theirs when the user didn't re-order; what the other side doesn't know goes next to
  // the item it followed
  const ids = (list) => list.map((x) => x.id);
  const kept = (list) => ids(list).filter((id) => b.has(id) && m.has(id));
  const mineMoved = !same(kept(base), kept(mine));
  const [lead, rest] = mineMoved ? [ids(mine), ids(theirs)] : [ids(theirs), ids(mine)];
  const order = lead.filter((id) => merged.has(id));
  const seen = new Set(order);
  rest.forEach((id, i) => {
    if (seen.has(id) || !merged.has(id)) return;
    const before = rest.slice(0, i).reverse().find((x) => seen.has(x));
    order.splice(before === undefined ? 0 : order.indexOf(before) + 1, 0, id);
    seen.add(id);
  });
  return order.map((id) => merged.get(id));
}

/** A new document with both sides' changes since `base`. None of the three is changed. */
export function mergeDocs(base, mine, theirs) {
  const doc = structuredClone(mergeObject(base, mine, theirs));
  doc.updatedAt = Math.max(mine.updatedAt || 0, theirs.updatedAt || 0);
  const tracks = new Set(doc.tracks.map((t) => t.id));
  const now = new Map(mine.clips.map((c) => [c.id, c]));
  for (const c of doc.clips) {
    const m = now.get(c.id);
    const track = doc.tracks.find((t) => t.id === c.trackId);
    if (track?.main && doc.settings?.magnetic) continue;
    const lost = !tracks.has(c.trackId); // its track was deleted on the other side
    // a clip they placed may now sit on one the user put there: it goes to a free track
    const placed = !m || m.start !== c.start || m.duration !== c.duration || m.trackId !== c.trackId;
    if (!lost && !(placed && overlaps(doc, c.trackId, c.start, clipEnd(c), [c.id]))) continue;
    c.trackId = trackWithRoom(doc, track?.type || (c.kind === 'audio' ? 'audio' : 'video'), c.start, clipEnd(c), lost ? null : c.trackId, [c.id]).id;
  }
  // the magnetic main track never has gaps or overlaps
  if (doc.settings?.magnetic) for (const t of doc.tracks) if (t.main) compactTrack(doc, t.id);
  return doc;
}
