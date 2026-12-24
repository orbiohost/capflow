/*
 * Roto Brush mattes the renderer needs at once: which clips are cut by one (`clip.roto`), the matte
 * file each uses, and the picture for a moment. While the brush is in hand (`rotoView`) its layer
 * shows whole in the viewer (never in an export), with what is left out dimmed.
 *   clip.roto = { mediaId, on, invert, strokes: [{ id, t (source seconds), pts, size, sub }], used: [stroke ids the file was made with] }
 */
import { getBlob } from '../media';
import { sourceTimeAt } from '../model';
import { matteIndex, readMattes, unpackMatte } from './matteFile';

const files = new Map(); // media id -> { m, shown: Map(frame -> canvas) } | Promise
const KEEP = 6;

/** The brush at work: { clipId, frame: { t, step, w, h, a } | null }. */
export const rotoView = { clipId: null, frame: null };

export const isViewed = (clip, brushing) => !!brushing && rotoView.clipId && (clip.from0 || clip).id === rotoView.clipId;
const hasPathMask = (clip) => !!clip.masks?.some((m) => m.mode !== 'none' && m.points?.length > 2);
export const hasRoto = (clip, brushing) => !!(clip.roto && clip.roto.on !== false && clip.roto.mediaId) || !!(clip.roto && isViewed(clip, brushing));
/** Is the layer cut out before its effects: by drawn masks, or by the Roto Brush? `brushing`: drawn for the viewer. */
export const isMasked = (clip, brushing) => hasPathMask(clip) || hasRoto(clip, brushing);

/** Load a matte file (once). Resolves when it can be drawn. */
export function loadMattes(id) {
  const f = files.get(id);
  if (f) return f.m ? Promise.resolve() : f;
  const p = getBlob(id)
    .then((b) => (b ? b.arrayBuffer() : null))
    .then((buf) => (buf ? files.set(id, { m: readMattes(buf), shown: new Map() }) : files.delete(id)))
    .catch((e) => {
      files.delete(id);
      console.warn('[studio] matte failed', id, e);
    });
  files.set(id, p);
  return p;
}
/** A matte file's content, to go on from. */
export async function mattesOf(id) {
  await loadMattes(id);
  return files.get(id)?.m || null;
}

function toCanvas(a, w, h, invert) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const img = new ImageData(w, h);
  for (let i = 0; i < a.length; i++) img.data[i * 4 + 3] = invert ? 255 - a[i] : a[i];
  c.getContext('2d').putImageData(img, 0, 0);
  return c;
}

/**
 * What cuts the clip at layer time lt: { pic (its alpha is the matte), dim } or null when nothing
 * does (yet: `wait` gets what to wait for).
 */
export function rotoAt(clip, lt, wait, brushing) {
  if (!hasRoto(clip, brushing)) return null;
  const src = sourceTimeAt(clip.from0 || clip, lt);
  const { mediaId, invert } = clip.roto;
  const viewed = isViewed(clip, brushing);
  const v = rotoView.frame;
  if (viewed && v && src >= v.t - 1e-3 && src < v.t + v.step - 1e-3) return { pic: (v.pic ||= toCanvas(v.a, v.w, v.h, false)), dim: true };
  if (!mediaId) return null;
  const f = files.get(mediaId);
  if (!f?.m) {
    wait?.push(loadMattes(mediaId));
    return null;
  }
  const i = matteIndex(f.m, src);
  if (i < 0) return null;
  const inv = !!invert && !viewed;
  const key = inv ? -1 - i : i;
  let pic = f.shown.get(key);
  if (!pic) {
    pic = toCanvas(unpackMatte(f.m.frames[i], f.m.w * f.m.h), f.m.w, f.m.h, inv);
    f.shown.set(key, pic);
    if (f.shown.size > KEEP) f.shown.delete(f.shown.keys().next().value);
  }
  return { pic, dim: viewed };
}
