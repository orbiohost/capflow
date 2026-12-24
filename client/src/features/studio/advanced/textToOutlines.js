/*
 * Create Shapes from Text and Create Masks from Text (After Effects' Layer > Create): a text
 * layer's letters as editable outlines.
 *
 * Shapes: a shape layer (or one per character) with the same timing, transform, parent, effects
 * and animation as the text, filled and outlined as the text is.
 * Masks: one mask per outline, holes (the inside of an o, a, B…) set to Subtract. They go on a new
 * solid of the text's colour that moves with the text, or on another layer, where they are fixed
 * where the text is at the playhead (video inside the letters).
 * The text layer is hidden, as After Effects does, so the outlines show in its place.
 */
import { useStudio } from '../store';
import { frameSize, textWithPath, withWordsAt } from '../model';
import { getPlayer } from '../engine/player';
import { toFrame, toLocal } from '../layoutSpace';
import { contourArea, contourBounds, textOutlines } from '../engine/textOutlines';
import { addMask, commitComp, compAt, duplicateLayers, toCompTime } from './comp';
import { writeAnchor } from './anchor';

const S = useStudio.getState;
const MAX_MASKS = 400;
// layers masks can go on
export const MASKABLE = (c) => !['audio', 'camera', 'light', 'null'].includes(c.kind);

/**
 * The text layer `id` of the open composition (or of `path`). agent: the AI assistant asked, so
 * what goes wrong is thrown for it to read, and the user's selection and messages are left alone.
 */
function textLayer(id, { path, agent, time } = {}) {
  const st = S();
  const at = path || st.compPath;
  const comp = compAt(st.doc, at);
  const clip = comp.clips.find((c) => c.id === id);
  if (clip?.kind !== 'text') {
    if (agent) throw new Error('That layer is not a text layer');
    return null;
  }
  // animated Source Text: the words it shows at the playhead
  const lt = (agent ? time ?? clip.start : toCompTime(comp, st.time)) - clip.start;
  return { st, comp, clip: withWordsAt(clip, lt), path: at, agent: !!agent };
}

/** The outlines, or null with a message saying why there are none. */
async function outlinesOf(st, clip, agent = false) {
  if (!agent) st.notify(`Reading the outlines of ${clip.text.font || 'the font'}…`);
  const r = await textOutlines(textWithPath(clip), st.doc);
  if (!r.glyphs.length) {
    const msg = `Couldn't read the letters of "${clip.text.font}". Fonts from Google Fonts and fonts uploaded to the project work; fonts only on this computer don't.`;
    if (agent) throw new Error(msg);
    st.notify(msg, 'error');
    return null;
  }
  if (r.missing.length && !agent) st.notify(`${r.missing.length} letter${r.missing.length === 1 ? '' : 's'} (${[...new Set(r.missing)].slice(0, 6).join(' ')}) had no outline in the font and ${r.missing.length === 1 ? 'was' : 'were'} left out.`, 'error');
  return r;
}

// a copy of the text layer that becomes something else: same timing, transform, parent and effects
function copyOf(cd, id) {
  const [copyId] = duplicateLayers(cd, [id]);
  const c = cd.clips.find((x) => x.id === copyId);
  delete c.text;
  for (const k of Object.keys(c.keyframes || {})) if (k.startsWith('text.')) delete c.keyframes[k];
  c.hidden = false;
  return c;
}

// the anchor moves by the opposite of (dx, dy) design units, so a picture centred there sits in place
function shiftAnchor(c, dx, dy, W, H) {
  const ox = (dx * H) / 1080 / W, oy = dy / 1080;
  c.transform.ax = (c.transform.ax ?? 0) - ox;
  c.transform.ay = (c.transform.ay ?? 0) - oy;
  c.keyframes?.ax?.forEach((f) => (f.v -= ox));
  c.keyframes?.ay?.forEach((f) => (f.v -= oy));
}

/**
 * Create Shapes from Text. perChar: one shape layer per character. Returns the new layers' ids.
 * agent (the AI assistant): `path` is the composition, `time` a time in it (default the layer's start).
 */
export async function textToShapes(id, { perChar = false, agent = false, path: at, time } = {}) {
  const t0 = textLayer(id, { path: at, agent });
  if (!t0) return [];
  const { st, comp, clip: src, path } = t0;
  const r = await outlinesOf(st, src, agent);
  if (!r) return [];
  const { width: W, height: H } = frameSize(st.doc.settings);
  const lt = Math.max(0, Math.min(src.duration, (agent ? (time ?? src.start) : toCompTime(comp, st.time)) - src.start));
  const pivotAnimated = ['scale', 'scaleY', 'rotation'].some((k) => src.keyframes?.[k]?.length > 1);
  const groups = perChar ? r.glyphs.map((g) => [g]) : [r.glyphs];
  const s = src.text;
  const ids = commitComp(path, (cd) => {
    const out = [];
    for (const group of groups) {
      const all = group.flatMap((g) => g.contours);
      const b = contourBounds(all);
      const bw = Math.max(1e-3, b.x1 - b.x0), bh = Math.max(1e-3, b.y1 - b.y0);
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
      const boxed = (list) => list.map((k) => ({
        closed: true,
        points: k.points.map((p) => ({ x: (p.x - cx) / bw, y: (p.y - cy) / bh, ix: p.ix / bw, iy: p.iy / bh, ox: p.ox / bw, oy: p.oy / bh })),
      }));
      // words in colours of their own: a part of the drawing per colour
      const colours = new Map();
      for (const g of group) {
        const key = JSON.stringify(g.color ?? null);
        colours.set(key, [...(colours.get(key) || []), g]);
      }
      const several = colours.size > 1;
      const c = copyOf(cd, id);
      c.kind = 'shape';
      c.name = perChar ? group[0].text : `${src.name || 'Text'} Outlines`;
      c.shape = {
        ...(several
          ? { type: 'vector', parts: [...colours.values()].map((list) => ({ contours: boxed(list.flatMap((g) => g.contours)), ...(list[0].color !== undefined ? { fill: list[0].color } : {}) })) }
          : { type: 'contours', contours: boxed(all), rule: 'nonzero' }),
        w: bw, h: bh, anim: 'none',
        fill: (several ? undefined : group[0].color) ?? s.color ?? '#ffffff', stroke: s.strokeColor || '#000000',
        // text draws its outline twice as wide, behind the letters: the same look
        strokeWidth: s.strokeWidth > 0 ? s.strokeWidth * 2 : 0, strokeBehind: s.strokeWidth > 0, cap: 'round',
      };
      shiftAnchor(c, cx, cy, W, H);
      // a letter of its own turns and scales on the spot (unless that would change the motion)
      if (perChar && !pivotAnimated) writeAnchor(cd, c.id, structuredClone(c), { ax: 0, ay: 0, lt, W, H, keep: true });
      out.push(c.id);
    }
    cd.clips.find((c) => c.id === id).hidden = true;
    return out;
  });
  if (ids?.length && !agent) {
    st.select(ids);
    st.notify(`${ids.length === 1 ? 'A shape layer' : `${ids.length} shape layers`} from the text; the text layer is hidden.`);
  }
  return ids || [];
}

/** Masks for every outline of the glyphs, holes subtracted: [{ name, points (mapped), mode }] */
function maskList(glyphs, map) {
  const out = [];
  for (const g of glyphs) {
    const list = g.contours.map((c) => ({ c, area: contourArea(c) })).sort((a, b) => Math.abs(b.area) - Math.abs(a.area));
    const outer = Math.sign(list[0]?.area || 1);
    for (const { c, area } of list) {
      const points = c.points.map((p) => {
        const [x, y] = map(p.x, p.y);
        const [ix, iy] = map(p.x + p.ix, p.y + p.iy);
        const [ox, oy] = map(p.x + p.ox, p.y + p.oy);
        return { x, y, ix: ix - x, iy: iy - y, ox: ox - x, oy: oy - y };
      });
      const hole = Math.sign(area) !== outer;
      out.push({ name: hole ? `${g.text} (inside)` : g.text, points, mode: hole ? 'subtract' : 'add' });
    }
  }
  return out;
}

/**
 * Create Masks from Text. targetId: the layer the masks go on (fixed where the text is at the
 * playhead); none: a new solid of the text's colour that moves with the text.
 */
export async function textToMasks(id, { targetId = null, agent = false, path: at } = {}) {
  const t0 = textLayer(id, { path: at, agent });
  if (!t0) return null;
  const { st, comp, clip: src, path } = t0;
  // the assistant: on a new solid only (a target layer needs the frame the user's viewer drew)
  if (agent && targetId) throw new Error('Masks from text go on a new solid here');
  const target = targetId && comp.clips.find((c) => c.id === targetId);
  if (targetId && !target) return null;
  // the target's place on screen, from the frame the viewer drew last
  let map;
  const { width: W, height: H } = frameSize(st.doc.settings);
  if (target) {
    const player = getPlayer();
    const byId = new Map((player?.layout || []).map((e) => [e.id, e]));
    const eT = byId.get(src.id), eD = byId.get(target.id);
    if (!eT || !eD) {
      st.notify('Move the playhead to where both layers show, then try again.', 'error');
      return null;
    }
    const lpx = (player.layoutSize?.h || H) / 1080;
    const mxT = (eT.x0 + eT.x1) / 2, myT = (eT.y0 + eT.y1) / 2;
    const wD = eD.x1 - eD.x0 || 1, hD = eD.y1 - eD.y0 || 1, mxD = (eD.x0 + eD.x1) / 2, myD = (eD.y0 + eD.y1) / 2;
    map = (x, y) => {
      const [fx, fy] = toFrame(eT, mxT + x * lpx, myT + y * lpx);
      const [lx, ly] = toLocal(eD, fx, fy);
      return [(lx - mxD) / wD, (ly - myD) / hD];
    };
  } else {
    // a full-frame solid with the text's transform: -0.5..0.5 of the frame around the text's middle
    map = (x, y) => [(x * H) / 1080 / W, y / 1080];
  }
  const r = await outlinesOf(st, src, agent);
  if (!r) return null;
  const masks = maskList(r.glyphs, map);
  if (masks.length > MAX_MASKS) {
    if (agent) throw new Error(`That is ${masks.length} masks, more than ${MAX_MASKS}. Make shapes from this much text instead.`);
    st.notify(`That is ${masks.length} masks, more than ${MAX_MASKS}. Use Create Shapes from Text for this much text.`, 'error');
    return null;
  }
  const layerId = commitComp(path, (cd) => {
    let lid = targetId;
    if (!target) {
      const c = copyOf(cd, id);
      c.kind = 'color';
      c.fill = src.text.color ?? '#ffffff';
      c.name = `${src.name || 'Text'} Outlines`;
      lid = c.id;
    }
    for (const m of masks) {
      const mid = addMask(cd, lid, m.points, m.name);
      const mask = cd.clips.find((c) => c.id === lid)?.masks?.find((x) => x.id === mid);
      if (mask) mask.mode = m.mode;
    }
    cd.clips.find((c) => c.id === id).hidden = true;
    return lid;
  });
  if (layerId && !agent) {
    st.select([layerId]);
    st.notify(`${masks.length} masks ${target ? `on ${target.name || 'the layer'}` : 'on a new solid'}; the text layer is hidden.`);
  }
  return layerId;
}
