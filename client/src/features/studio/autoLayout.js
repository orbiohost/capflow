/*
 * Auto layout in the editor (what it does: @framity/shared/studio/autoLayout): measures layers with
 * the real fonts and drawing code, and lays the boxes out again after every change of the document,
 * so a card always fits its words. An edit and the layout that follows from it are one undo step.
 */
import { flowOf, hasFlow, layoutClips, setFlow, wrapInFlow } from '@framity/shared/studio/autoLayout';
import { eachClipList } from '@framity/shared/studio/comps';
import { frameSize } from './model';
import { setReflow, useStudio } from './store';
import { drawnTextSize } from './engine/draw';
import { drawMotion } from './engine/motion';
import { drawnSize } from './engine/layerMath';
import { commitComp, compAt } from './advanced/comp';
import { pathOf } from './scope';

const S = useStudio.getState;

let scratch = null;
const pad = () => (scratch ||= document.createElement('canvas').getContext('2d'));
let sizes = new Map(); // what was measured, by what it says: text and graphics are the slow part

function measured(key, fn) {
  let v = sizes.get(key);
  if (v === undefined) {
    if (sizes.size > 500) sizes.clear();
    sizes.set(key, (v = fn()));
  }
  return v;
}

/** A layer's size in px of a 1080-high frame, before its scale. null: it can't be known. */
export function layerSize(clip, media, aspect) {
  if (clip.kind === 'text') {
    if (!clip.text?.content?.trim()) return { w: 0, h: 0 };
    return measured(JSON.stringify(clip.text), () => drawnTextSize(clip.text));
  }
  if (clip.kind === 'shape') return { w: clip.shape.w || 300, h: clip.shape.h || 300 };
  if (clip.kind === 'motion') {
    // as it is once it has built, before it leaves
    return measured(`${aspect}|${clip.duration}|${JSON.stringify(clip.motion)}`, () => {
      const ctx = pad();
      ctx.save();
      try {
        const r = drawMotion(ctx, clip.motion, clip.duration * 0.6, clip.duration, 1, 1080 * aspect, 1080);
        return r && r.w > 0 ? { w: r.w, h: r.h } : null;
      } catch {
        return null;
      } finally {
        ctx.restore();
      }
    });
  }
  if (clip.kind === 'sticker') {
    if (clip.sticker?.type === 'social') return { w: 420, h: 120 };
    const s = (clip.sticker?.size || 220) * 1.1;
    return { w: s, h: s };
  }
  const box = clip.box || { w: 1, h: 1 };
  if (['compound', 'color', 'placeholder', 'overlay'].includes(clip.kind)) return { w: box.w * 1080 * aspect, h: box.h * 1080 };
  const { dw, dh } = drawnSize(clip, media, 1080 * aspect, 1080);
  const c = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  return { w: dw * (1 - c.l - c.r), h: dh * (1 - c.t - c.b) };
}

const lists = (doc) => {
  const out = [];
  eachClipList(doc, (clips, holder) => hasFlow(clips) && out.push(holder));
  return out;
};

/**
 * Lay out every box of a document you own. top: only its own timeline is yours (a partial draft).
 * before: the document as it was, to tell what the user dragged. look: only tell whether anything
 * would move. Returns whether anything moved.
 */
function reflow(doc, before = null, { top = false, look = false } = {}) {
  const holders = top ? (hasFlow(doc.clips) ? [doc] : []) : lists(doc);
  if (!holders.length) return false;
  const { width, height } = frameSize(doc.settings);
  const aspect = width / height;
  const media = new Map(doc.media.map((m) => [m.id, m]));
  let old = null;
  const prev = before && ((id) => {
    if (!old) {
      old = new Map();
      eachClipList(before, (clips) => clips.forEach((c) => old.set(c.id, c)));
    }
    return old.get(id);
  });
  let moved = false;
  for (const holder of holders) {
    const clips = layoutClips(holder.clips, (c) => layerSize(c, media.get(c.mediaId), aspect), aspect, prev);
    if (clips === holder.clips) continue;
    if (look) return true;
    holder.clips = clips;
    moved = true;
  }
  return moved;
}

/** What came in from outside (opened, synced, undone) or was measured before its font arrived. */
function settle() {
  const { doc } = S();
  if (!doc || !reflow(doc, null, { look: true })) return;
  const draft = structuredClone(doc);
  if (reflow(draft)) S().settleDoc(draft);
}

if (typeof window !== 'undefined') {
  setReflow(reflow);
  let queued = false;
  const later = () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      settle();
    });
  };
  let last = null;
  useStudio.subscribe((s) => {
    if (s.doc === last) return;
    last = s.doc;
    // the editor's own edits were laid out as they were made
    if (s.doc && s.laidOut !== s.doc) later();
  });
  document.fonts?.addEventListener?.('loadingdone', () => {
    sizes = new Map();
    later();
  });
}

// ---- what the panels call ----------------------------------------------------------------------

/** Where layers of the open composition are, { x, y, w, h } in frame pixels, without their parents' help. */
function boundsOf(list, media, W, H) {
  const px = H / 1080;
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const c of list) {
    const size = layerSize(c, media.find((m) => m.id === c.mediaId), W / H) || { w: 200, h: 200 };
    const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
    const w = size.w * px * (c.transform.scale || 1), h = size.h * px * (c.transform.scaleY ?? c.transform.scale ?? 1);
    const cx = (box.x + box.w / 2 + c.transform.x) * W, cy = (box.y + box.h / 2 + c.transform.y) * H;
    l = Math.min(l, cx - w / 2); r = Math.max(r, cx + w / 2); t = Math.min(t, cy - h / 2); b = Math.max(b, cy + h / 2);
  }
  return { x: l, y: t, w: r - l, h: b - t };
}

/** Put the selected layers in a box that lays them out. One layer: a box that fits it. */
export function boxAround(ids, flow = {}, look) {
  const st = S(), comp = compAt(st.doc, st.compPath);
  const list = ids.map((id) => comp.clips.find((c) => c.id === id)).filter((c) => c && !['audio', 'null', 'camera', 'light', 'adjustment', 'model'].includes(c.kind));
  if (!list.length) return st.notify('Select the layers to put in a box', 'error');
  const { width: W, height: H } = frameSize(st.doc.settings);
  const bounds = boundsOf(list, st.doc.media, W, H);
  // several layers already in a line: a row or a column, whichever they stand in
  const dir = flow.dir || (list.length > 1 && bounds.w / W > (bounds.h / H) * 0.8 && bounds.w > bounds.h ? 'row' : 'column');
  const one = list.length === 1;
  const id = commitComp(st.compPath, (cd) => wrapInFlow(cd, list.map((c) => c.id), { ...(one ? { padX: 44, padY: 26 } : {}), ...flow, dir }, {
    bounds, settings: st.doc.settings, name: one ? 'Text box' : 'Auto layout', look: look || { fill: one ? '#5b5bf6' : 'rgba(255,255,255,0.12)', radius: one ? 24 : 32 },
  }));
  if (id) st.select([id]);
  return id;
}

export const changeFlow = (id, changes, key) => S().commit((d) => {
  return setFlow(compAt(d, pathOf(d, id) || []), id, changes);
}, key && `flow.${id}.${key}`);

export { flowOf };
