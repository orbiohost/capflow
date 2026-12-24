/*
 * Compositions. A composition is a timeline of its own ({ tracks, clips, duration }) that plays as
 * one clip ("compound") wherever it is used.
 *
 *   doc.comps   the project's library: [{ id, name, nested, folder, label, createdAt }]
 *   a use       a clip { kind: 'compound', compId, name, nested }
 *
 * Every use of a composition shows the same thing: edit it once and all of them follow, the way a
 * pre-comp does in After Effects. Uses carry the content themselves, so everything that draws,
 * plays or exports a project only ever looks at clips; linkComps() puts the same content (and
 * name) back in every use after an edit.
 */
import { clipEnd, makeTrack, projectDuration, settleRovers, uid } from './model.js';

const isUse = (c) => c.kind === 'compound' && !!c.nested;
/** Ids of library entries, as they appear in an open-composition path. */
export const isCompId = (id) => typeof id === 'string' && id.startsWith('cp_');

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

/** How long a composition is: its set length, or longer when its clips go past it. */
/** Its own fixed length (nested.fixed), or as long as its layers. */
export const compDuration = (nested) => (nested?.fixed && nested.duration > 0 ? nested.duration : null) ?? (Math.max(nested?.duration || 0, nested ? projectDuration(nested) : 0) || 5);
/** Past the end of a composition with a fixed length: nothing shows. */
export const pastEnd = (nested, t) => !!nested?.fixed && nested.duration > 0 && t >= nested.duration - 1e-6;

/** Every use of a composition in the project, nested ones too: fn(clip, holderClips). */
export function eachUse(doc, fn) {
  const seen = new Set();
  const walk = (clips) => {
    for (const c of clips || []) {
      if (!isUse(c)) continue;
      fn(c, clips);
      if (seen.has(c.nested)) continue;
      seen.add(c.nested);
      walk(c.nested.clips);
    }
  };
  walk(doc.clips);
  for (const e of doc.comps || []) {
    if (seen.has(e.nested)) continue;
    seen.add(e.nested);
    walk(e.nested?.clips);
  }
}

/** Every clip list in the project: the timeline, and each composition's (once per copy). */
export function eachClipList(doc, fn) {
  const seen = new Set();
  const walk = (holder) => {
    if (!holder?.clips || seen.has(holder)) return;
    seen.add(holder);
    fn(holder.clips, holder);
    for (const c of holder.clips) if (c.nested) walk(c.nested);
  };
  walk(doc);
  for (const e of doc.comps || []) walk(e.nested);
}

export const compOf = (doc, id) => (doc.comps || []).find((e) => e.id === id) || null;

/** Whether composition `id` is, or holds somewhere inside, composition `target`. */
export function compHolds(doc, id, target) {
  if (id === target) return true;
  const seen = new Set();
  const walk = (clips) => (clips || []).some((c) => {
    if (!isUse(c)) return false;
    if (c.compId === target) return true;
    if (seen.has(c.nested)) return false;
    seen.add(c.nested);
    return walk(c.nested.clips);
  });
  return walk(compOf(doc, id)?.nested?.clips);
}

/** How many clips play composition `id` (on the timeline and inside other compositions). */
export function compUses(doc, id) {
  let n = 0;
  eachUse(doc, (c) => (n += c.compId === id ? 1 : 0));
  return n;
}

/** A name no composition has yet: "Comp 1", "Comp 2"… (or "Intro 2" after "Intro"). */
export function freeCompName(doc, base = 'Pre-comp') {
  const names = new Set((doc.comps || []).map((e) => e.name));
  const plain = base === 'Comp' || base === 'Pre-comp';
  if (!plain && !names.has(base)) return base;
  const stem = base.replace(/ \d+$/, '');
  let n = plain ? 1 : 2;
  while (names.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}

const newEntry = (c, name) => ({ id: uid('cp_'), name, nested: c.nested, folder: '', label: null, createdAt: Date.now() });

/**
 * After an edit (or on open, prev = null): every composition is in the library, and every use of
 * one has its current content and name. `prev` is the document before the edit: it tells which
 * copy changed. Nothing shared with `prev` is written to (undo keeps those objects); changed parts
 * are replaced in `doc`, which the caller owns.
 */
export function linkComps(doc, prev = null) {
  if (!doc) return doc;
  eachClipList(doc, settleRovers);
  let any = !!doc.comps?.length;
  if (!any) eachUse(doc, () => (any = true));
  if (!any) return doc;

  // only a use that was there before can have been edited: a pasted one may carry old content
  const known = new Set();
  if (prev) eachUse(prev, (c) => known.add(c.id));
  const before = new Map((prev?.comps || []).map((e) => [e.id, e]));
  const lib = new Map((doc.comps || []).map((e) => [e.id, e]));
  const order = [...lib.keys()];
  const found = new Map(); // comp id -> { nested: Set, names: Set }
  const fresh = new Map(); // a use's content -> the entry made for it
  const idOf = new Map(); // use without a comp id -> the one it gets
  const note = (id, nested, name) => {
    let f = found.get(id);
    if (!f) found.set(id, (f = { nested: new Set(), names: new Set() }));
    if (nested) f.nested.add(nested);
    if (name) f.names.add(name);
  };
  for (const e of lib.values()) note(e.id, e.nested, e.name);
  eachUse(doc, (c) => {
    let id = c.compId;
    if (!id || !lib.has(id)) {
      // a new pre-comp, an inserted template, a project from before the library, or a pasted use
      // of a composition that was deleted since: it gets its entry (back)
      let e = fresh.get(id || c.nested);
      if (!e) {
        const taken = new Set([...lib.values()].map((x) => x.name));
        const base = c.name || 'Comp 1';
        let name = base, n = 2;
        // pre-comps of older projects were all called the same: number them
        if (!id) while (taken.has(name)) name = `${base.replace(/ \d+$/, '')} ${n++}`;
        e = newEntry(c, name);
        if (id) e.id = id;
        fresh.set(id || c.nested, e);
        lib.set(e.id, e);
        order.push(e.id);
        note(e.id, e.nested, e.name);
      }
      id = e.id;
      idOf.set(c, id);
      note(id, c.nested, null);
      return;
    }
    const current = !before.has(id) || known.has(c.id);
    note(id, current ? c.nested : null, current ? c.name : null);
  });

  // which content and name each composition has now: the one that is not the old one
  const content = new Map(), names = new Map();
  for (const id of order) {
    const was = before.get(id), f = found.get(id);
    let nested = lib.get(id).nested;
    if (f.nested.size > 1 || (was && nested !== was.nested)) {
      if (was) {
        const changed = [...f.nested].filter((n) => n !== was.nested && !deepEqual(n, was.nested));
        nested = changed.length ? changed[changed.length - 1] : was.nested;
      } else nested = [...f.nested].pop();
    }
    content.set(id, nested);
    const list = [...f.names];
    names.set(id, (was && list.find((n) => n !== was.name)) || lib.get(id).name || list[0] || 'Comp');
  }

  // put them back everywhere, inside out, replacing only what differs
  const done = new Map();
  const settle = (id, trail) => {
    if (done.has(id)) return done.get(id);
    const nested = content.get(id);
    if (trail.includes(id)) return nested; // a loop can't be made in the editor; never hang on one
    const clips = settleClips(nested.clips, [...trail, id]);
    const out = clips === nested.clips ? nested : { ...nested, clips };
    done.set(id, out);
    return out;
  };
  const settleClips = (clips, trail) => {
    let same = true;
    const out = clips.map((c) => {
      if (!isUse(c)) return c;
      const id = idOf.get(c) || c.compId;
      if (trail.includes(id)) return c;
      const nested = settle(id, trail), name = names.get(id);
      if (c.nested === nested && c.name === name && c.compId === id) return c;
      same = false;
      return { ...c, compId: id, name, nested };
    });
    return same ? clips : out;
  };
  doc.clips = settleClips(doc.clips, []);
  const comps = order.map((id) => {
    const e = lib.get(id), nested = settle(id, []), name = names.get(id);
    return e.nested === nested && e.name === name ? e : { ...e, nested, name };
  });
  const same = doc.comps?.length === comps.length && comps.every((e, i) => e === doc.comps[i]);
  if (!same) doc.comps = comps;
  return doc;
}

// ---- composition size ----------------------------------------------------------------------------
//
// A composition can be smaller than the frame (After Effects' comp size, "pre-compose to the layer
// bounds"): nested.frame = { x, y, w, h } is the part of the frame it shows, in pixels of
// nested.ref = { w, h } (the canvas size it was measured on). Its layers keep the coordinates they
// had, so nothing inside moves or needs converting; each use of the comp is placed by its `box` (the
// same window as fractions of the frame), so its handles, anchor and effects cover that area only.
// Without nested.frame a composition is the whole frame, as before.

/** A sized composition's window as fractions of the frame, or null (the whole frame). */
export function compFrame(nested) {
  const f = nested?.frame, r = nested?.ref;
  if (!f || !(r?.w > 0) || !(r?.h > 0) || !(f.w > 0) || !(f.h > 0)) return null;
  return { x: f.x / r.w, y: f.y / r.h, w: f.w / r.w, h: f.h / r.h };
}

/** Where a use of the composition sits in the frame (clip.box). */
export const compBox = (nested) => compFrame(nested) || { x: 0, y: 0, w: 1, h: 1 };

/** The composition's size in pixels on a canvas of `width` × `height`. */
export function compPixels(nested, width, height) {
  const f = compFrame(nested);
  return f ? { width: Math.round(f.w * width), height: Math.round(f.h * height) } : { width, height };
}

/**
 * A window (pixels) made whole and kept inside the canvas `ref` (a composition shows only what is
 * on the canvas). Returns null when it covers the whole canvas: that is an ordinary composition.
 */
export function fitFrame(frame, ref) {
  if (!frame || !(ref?.w > 0) || !(ref?.h > 0)) return null;
  const x0 = Math.max(0, Math.floor(frame.x)), y0 = Math.max(0, Math.floor(frame.y));
  const x1 = Math.min(ref.w, Math.ceil(frame.x + frame.w)), y1 = Math.min(ref.h, Math.ceil(frame.y + frame.h));
  if (x1 - x0 < 2 || y1 - y0 < 2) return null;
  if (x0 === 0 && y0 === 0 && x1 === ref.w && y1 === ref.h) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/**
 * Give composition `compId` a size (frame: pixels on `ref`, or null for the whole frame). Every use
 * moves its box along, so the picture stays where it was; only the part outside is cut away.
 */
export function setCompFrame(doc, compId, frame, ref) {
  const e = compOf(doc, compId);
  if (!e?.nested) return false;
  const fit = fitFrame(frame, ref);
  const nested = { ...e.nested };
  if (fit) Object.assign(nested, { frame: fit, ref: { w: ref.w, h: ref.h } });
  else {
    delete nested.frame;
    delete nested.ref;
  }
  e.nested = nested;
  const box = compBox(nested);
  eachUse(doc, (c) => {
    if (c.compId !== compId) return;
    c.nested = nested;
    c.box = { ...box };
  });
  return true;
}

// ---- library edits -----------------------------------------------------------------------------

/** A new empty composition in the library. Returns its id. */
export function newComp(doc, { name, duration = 10 } = {}) {
  const e = newEntry({ nested: { duration, tracks: [makeTrack('video', { name: 'Video 1' })], clips: [] } }, name || freeCompName(doc, 'Comp'));
  doc.comps = [...(doc.comps || []), e];
  return e.id;
}

/** A composition made on the timeline (a 'compound' clip with its content) joins the library. Returns its id. */
export function addToLibrary(doc, clip) {
  const e = newEntry(clip, clip.name);
  doc.comps = [...(doc.comps || []), e];
  clip.compId = e.id;
  return e.id;
}

export function renameComp(doc, id, name) {
  const e = compOf(doc, id);
  if (!e || !name) return;
  e.name = name;
  eachUse(doc, (c) => c.compId === id && (c.name = name));
}

/** An independent copy in the library. With `use`, that clip plays the copy from now on. */
export function duplicateComp(doc, id, use = null) {
  const e = compOf(doc, id);
  if (!e) return null;
  // the layers keep their ids: expressions, essentials and the open use's values name them
  const copy = { ...structuredClone(e), id: uid('cp_'), name: freeCompName(doc, e.name), createdAt: Date.now() };
  doc.comps = [...doc.comps, copy];
  if (use) Object.assign(use, { compId: copy.id, name: copy.name, nested: copy.nested });
  return copy.id;
}

/** Remove a composition and every clip that plays it. */
export function deleteComp(doc, id) {
  doc.comps = (doc.comps || []).filter((e) => e.id !== id);
  eachClipList(doc, (clips, holder) => {
    if (clips.some((c) => c.compId === id)) holder.clips = clips.filter((c) => c.compId !== id);
  });
}

// ---- the open composition ----------------------------------------------------------------------

/**
 * The composition at `path`: clip ids of uses, from the project down, or first a library id
 * ("cp_…") when it was opened from the Media panel. [] = the project itself.
 */
export function compAt(doc, path = []) {
  doc = projectOf(doc);
  let holder = doc;
  const chain = [{ id: null, name: doc.name }];
  const valid = [];
  for (const id of path) {
    if (isCompId(id)) {
      const e = valid.length ? null : compOf(doc, id);
      if (!e?.nested) break;
      holder = e.nested;
      chain.push({ id, name: e.name || 'Composition', compId: id, clip: null });
    } else {
      const c = holder.clips.find((x) => x.id === id && isUse(x));
      if (!c) break;
      holder = c.nested;
      chain.push({ id, name: c.name || 'Composition', compId: c.compId, clip: c });
    }
    valid.push(id);
  }
  const root = holder === doc;
  return {
    root,
    path: valid,
    chain,
    holder,
    tracks: holder.tracks,
    clips: holder.clips,
    // a composition has its own time, from its first frame: opening one moves the playhead along
    offset: 0,
    rate: 1,
    duration: root ? Math.max(projectDuration(doc), 5) : compDuration(holder),
    magnetic: root && !!doc.settings.magnetic,
  };
}

/** The same moment in another composition: `time` in `from` (a path), seen in `to`. */
export function carryTime(doc, time, from, to) {
  const a = compAt(doc, from), b = compAt(doc, to);
  let n = 0;
  while (n < a.path.length && n < b.path.length && a.path[n] === b.path[n]) n++;
  let t = time;
  for (let i = a.path.length; i > n; i--) {
    const c = a.chain[i].clip;
    if (!c) return b.root ? 0 : Math.min(t, b.duration - 1 / 30);
    t = c.start + (t - (c.in || 0)) / (c.speed || 1);
  }
  for (let i = n + 1; i <= b.path.length; i++) {
    const c = b.chain[i].clip;
    if (!c) return 0;
    // the playhead is outside the clip: show its first frame, not an empty one
    t = t < c.start - 1e-6 || t >= clipEnd(c) - 1e-6 ? c.in || 0 : (c.in || 0) + (t - c.start) * (c.speed || 1);
  }
  return Math.max(0, t);
}

/** Keys of the document that belong to the open composition; everything else is the project's. */
const OWN = { tracks: null, clips: null, markers: [], workArea: null, guideLines: [] };

/** A document of just the open composition, to read (same object while nothing changed). */
const views = new WeakMap();
const projects = new WeakMap(); // view -> the project it was made from
/** The whole project, given it or a view of one of its compositions. */
export const projectOf = (doc) => projects.get(doc) || doc;
export function compView(doc, path) {
  doc = projectOf(doc);
  const comp = compAt(doc, path);
  if (comp.root) return doc;
  let byHolder = views.get(doc);
  if (!byHolder) views.set(doc, (byHolder = new WeakMap()));
  let v = byHolder.get(comp.holder);
  if (!v) {
    const h = comp.holder;
    v = { ...doc, tracks: h.tracks, clips: h.clips, markers: h.markers || OWN.markers, workArea: h.workArea || null, guideLines: h.guideLines || OWN.guideLines, settings: { ...doc.settings, magnetic: false, fps: h.fps || doc.settings.fps, length: h.fixed ? h.duration : undefined }, compDuration: comp.duration };
    byHolder.set(h, v);
    projects.set(v, doc);
  }
  return v;
}

/**
 * The same for editing: `draft` (a document you own) where the tracks, clips, markers and work
 * area are the composition's. Timeline ops work on it unchanged; anything else they write
 * (media, captions, the project's name) goes to the project.
 */
export function compDraft(draft, holder) {
  const settings = new Proxy(draft.settings, { get: (s, k) => (k === 'magnetic' ? false : k === 'fps' ? holder.fps || s.fps : k === 'length' ? (holder.fixed ? holder.duration : undefined) : s[k]), set: (s, k, v) => (k === 'magnetic' || (s[k] = v), true) });
  return new Proxy(draft, {
    get(d, k) {
      if (k === 'settings') return settings;
      if (k in OWN) return k === 'markers' ? (holder.markers ||= []) : holder[k];
      return d[k];
    },
    set(d, k, v) {
      if (k in OWN) holder[k] = v;
      else d[k] = v;
      return true;
    },
  });
}
