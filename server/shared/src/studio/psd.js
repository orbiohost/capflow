/*
 * A Photoshop file as a composition. The editor reads the file in a worker (client psd.worker.js) into
 * a plain tree; this makes the layers of it:
 *
 *   tree   { width, height, layers: [node], notes: [text] }   layers bottom first
 *          sharp: drawn from outlines, so a small page may fill the frame
 *   node   { name, kind: 'group' | 'layer', left, top, width, height, opacity, blend, hidden, clipping,
 *            picture (a key into `media`), mask: { picture, left, top, width, height } | null,
 *            drawing (outlines, as svg.js gives them, in the file's units), color (a fill with no pixels), text, layers (a group's), effects: [{ type, params }] }
 *
 * Every group is a pre-comp on the whole canvas, so places mean the same at every depth. A layer mask
 * is a hidden picture above the layer, used as its track matte: it can be moved and animated.
 */
import { addToLibrary, compBox, fitFrame } from './comps.js';
import { BLEND_MODES } from './catalog.js';
import { drawnSize } from './layerMath.js';
import { frameSize, makeClip, makeTrack, uid } from './model.js';
import { drawingBox, svgLayers } from './svgLayers.js';
import { styleRange } from './textRuns.js';

export const MAX_PSD_LAYERS = 300;
// pre-comps are drawn four deep: the groups below that are opened up into the one above
const MAX_DEPTH = 3;

const BLENDS = {
  'pass through': 'normal', normal: 'normal', dissolve: 'dissolve', darken: 'darken', multiply: 'multiply', 'color burn': 'color-burn',
  'linear burn': 'linear-burn', 'darker color': 'darker-color', lighten: 'lighten', screen: 'screen', 'color dodge': 'color-dodge',
  'linear dodge': 'add', 'lighter color': 'lighter-color', overlay: 'overlay', 'soft light': 'soft-light', 'hard light': 'hard-light',
  'vivid light': 'vivid-light', 'linear light': 'linear-light', 'pin light': 'pin-light', 'hard mix': 'hard-mix', difference: 'difference',
  exclusion: 'exclusion', subtract: 'subtract', divide: 'divide', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
};
const known = new Set(BLEND_MODES.map(([id]) => id));
/** Our blend mode for one of Photoshop's names, or null when there is none like it. */
export const psdBlend = (name) => {
  const id = BLENDS[name || 'normal'];
  return known.has(id) ? id : null;
};

// effect settings measured in the file's pixels
const PX = new Set(['distance', 'softness', 'size']);
const r5 = (n) => Math.round(n * 1e5) / 1e5;

/**
 * Add the file to the project's compositions. media: picture key -> media entry.
 * Returns { id, name, layers, notes }: notes say what could not be kept.
 */
export function addPsd(doc, tree, media, { name = 'Photoshop file', duration = 5 } = {}) {
  const { width: W, height: H } = frameSize(doc.settings);
  const k = Math.min(tree.sharp ? Infinity : 1, W / tree.width, H / tree.height);
  const notes = new Set(tree.notes || []);
  const x0 = (W - tree.width * k) / 2, y0 = (H - tree.height * k) / 2;
  let count = 0;

  /** Where a box of the file (px) goes: x, y as parts of the frame. */
  const place = (b) => ({ x: r5((x0 + (b.left + b.width / 2) * k) / W - 0.5), y: r5((y0 + (b.top + b.height / 2) * k) / H - 0.5) });
  const picture = (b, fields) => {
    const m = media[b.picture];
    if (!m) return null;
    const c = makeClip('image', { mediaId: m.id, duration, fit: 'contain', ...fields });
    const scale = r5((b.width * k) / drawnSize(c, m, W, H).dw);
    Object.assign(c.transform, place(b), { scale, scaleY: scale });
    return c;
  };
  const words = (n, fields) => {
    const t = n.text, px = (k * 1080) / H;
    const c = makeClip('text', {
      ...fields, duration,
      text: { content: t.content, shadow: false, capCenter: false, font: t.font, weight: t.weight, italic: t.italic, size: r5(t.size * px), color: t.color, align: t.align, letterSpacing: r5(t.spacing * px), lineHeight: t.lineHeight, uppercase: !!t.uppercase },
    });
    if (t.box) Object.assign(c.text, { box: true, boxW: r5(t.box.w * px * 1.01), boxH: r5(t.box.h * px), boxFit: 'none', vAlign: 'top' });
    for (const r of t.runs || []) styleRange(c.text, r.from, r.to, { ...r.style, ...(r.style.size ? { size: r5(r.style.size * px) } : {}) });
    Object.assign(c.transform, place(t.box ? { left: t.box.x, top: t.box.y, width: 0, height: 0 } : n), { rotation: r5(t.rotation || 0) });
    return c;
  };

  const outlines = (n, fields) => {
    const box = drawingBox(n.drawing), [l] = svgLayers(n.drawing, { scale: (k * 1080) / H, name: fields.name });
    const c = makeClip('shape', { ...fields, duration, shape: l.shape });
    Object.assign(c.transform, place({ left: box.x, top: box.y, width: box.w, height: box.h }));
    return c;
  };

  // a group's layers in its place, for groups that sit too deep
  const opened = (nodes) => nodes.flatMap((n) => {
    if (n.kind !== 'group') return [n];
    notes.add('groups more than three deep were opened up into the group above them');
    return opened(n.layers).map((l) => ({ ...l, hidden: l.hidden || n.hidden, opacity: (l.opacity ?? 1) * (n.opacity ?? 1) }));
  });

  const build = (all, depth) => {
    const nodes = depth >= MAX_DEPTH ? opened(all) : all;
    const tracks = [], clips = [];
    const put = (c) => {
      const t = makeTrack('video', { name: c.name });
      tracks.unshift(t);
      c.trackId = t.id;
      c.start = 0;
      clips.push(c);
      if (++count > MAX_PSD_LAYERS) throw new Error(`This file has more than ${MAX_PSD_LAYERS} layers. Merge some of them in Photoshop first`);
      return c;
    };
    let base = null; // the layer that clipped layers above it are cut by
    for (const n of nodes) {
      const fields = { name: String(n.name || 'Layer').slice(0, 80), hidden: !!n.hidden };
      let c = null;
      if (n.kind === 'group') {
        const inner = build(n.layers, depth + 1);
        if (!inner.clips.length) continue;
        c = makeClip('compound', { ...fields, duration, nested: { duration, ...inner } });
        if (n.blend === 'pass through' && n.layers.some((l) => psdBlend(l.blend) !== 'normal')) notes.add(`"${fields.name}" is a pass-through group: its blend modes now mix only inside the group`);
      } else if (n.text) c = words(n, fields);
      else if (n.picture) c = picture(n, fields);
      else if (n.drawing) c = outlines(n, fields);
      else if (n.color) c = makeClip('color', { ...fields, duration, ...(typeof n.color === 'string' ? { fill: n.color } : {}) });
      if (!c) continue;
      const blend = psdBlend(n.blend);
      if (blend) c.blend = blend;
      else notes.add(`"${fields.name}" uses the blend mode ${n.blend}, which is not here: it is Normal now`);
      c.transform.opacity = r5(n.opacity ?? 1);
      if (n.effects?.length) c.gfx = n.effects.map((e) => ({ id: uid('fx_'), type: e.type, enabled: true, params: Object.fromEntries(Object.entries(e.params).map(([key, v]) => [key, PX.has(key) ? r5(v * k) : v])) }));
      put(c);
      const clipTo = n.clipping ? base : null;
      if (!n.clipping) base = c;
      if (n.mask) {
        const m = picture(n.mask, { name: `${fields.name} mask`.slice(0, 80), hidden: true });
        if (m) {
          put(m);
          c.matte = { id: m.id, mode: 'alpha' };
        }
      } else if (clipTo) c.matte = { id: clipTo.id, mode: 'alpha' };
      if (n.mask && clipTo) notes.add(`"${fields.name}" has a mask and is clipped to the layer below: only its mask is used`);
    }
    return { tracks, clips };
  };

  const root = build(tree.layers, 0);
  if (!root.clips.length) throw new Error('This file has no layers that can be shown');
  const ref = { w: W, h: H };
  const frame = fitFrame({ x: x0, y: y0, w: tree.width * k, h: tree.height * k }, ref);
  const nested = { duration, ...root, ...(frame ? { frame, ref } : {}) };
  const clip = makeClip('compound', { name, duration, nested, box: compBox(nested) });
  const id = addToLibrary(doc, clip);
  return { id, name: clip.name, layers: count, notes: [...notes] };
}
