/*
 * The layer viewer (After Effects' Layer panel): one layer on its own, straight and filling the frame,
 * to paint, mask or roto it whatever it does in the composition. Only the preview: the project as it
 * is drawn there is a copy with the layer's movement, parent, matte and masks taken off.
 */
const MOVES = ['x', 'y', 'scale', 'scaleY', 'rotation', 'opacity', 'ax', 'ay', 'z', 'rx', 'ry', 'rz', 'ox', 'oy', 'oz'];
const EXPR = ['position', 'scale', 'rotation', 'opacity', 'anchor', 'orientation'];
const drop = (o, keys, more = () => false) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k) && !more(k))) : o);

const made = new WeakMap(); // doc -> { key, doc }

/** view: { clipId, effects } (effects: draw them too). */
export function layerDoc(doc, view) {
  const key = `${view.clipId}/${!!view.effects}`;
  const hit = made.get(doc);
  if (hit?.key === key) return hit.doc;
  const c = doc.clips.find((x) => x.id === view.clipId);
  if (!c) return doc;
  const { scaleY: _s, ...tr } = c.transform;
  const alone = {
    ...c,
    transform: { ...tr, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ax: 0, ay: 0, flipH: false, flipV: false },
    keyframes: drop(c.keyframes, MOVES), expr: drop(c.expr, EXPR, (k) => MOVES.includes(k)),
    parentId: null, ik: null, matte: null, masks: null, threeD: false, extrude: null, cloner: null, motionBlur: false, collapse: false, blend: 'normal', orient: undefined,
    hidden: false, solo: false, guide: false, fade: { in: 0, out: 0 }, transitionIn: null, transitionOut: null, kenBurns: null, ...(c.text?.anim ? { text: { ...c.text, anim: { ...c.text.anim, in: 'none', out: 'none', loop: 'none' } } } : {}),
    ...(view.effects ? {} : { gfx: null, effects: [] }),
  };
  const track = doc.tracks.find((t) => t.id === c.trackId);
  const out = { ...doc, clips: [alone], tracks: [{ ...track, hidden: false, solo: false }], captions: { ...doc.captions, enabled: false } };
  made.set(doc, { key, doc: out });
  return out;
}
