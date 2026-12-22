/*
 * Product video tools in the editor: device mockups, ready-made SaaS scenes, and zooming in where
 * something happens in a screen recording.
 */
import { compDraft } from '@framity/shared/studio/comps';
import { placeOnTop } from '@framity/shared/studio/layers';
import { DEVICES, makeMockup } from '@framity/shared/studio/mockups';
import { SAAS_SCENES, makeScene } from '@framity/shared/studio/saasScenes';
import { resolveEssential } from '@framity/shared/studio/hooks';
import { applyZooms, busyPoints } from '@framity/shared/studio/zooms';
import { compAt, toCompTime } from './advanced/comp';
import { frameSize } from './model';
import * as ops from './ops';
import { drawnSize } from './engine/layerMath';
import { layerFrames } from './engine/track/analyze';
import { runTask } from './actions';
import { useStudio } from './store';

const S = useStudio.getState;

/** Add what `make(project)` returns at the playhead of the open composition. */
function place(make) {
  const st = S(), comp = compAt(st.doc, st.compPath), at = Math.max(0, toCompTime(comp, st.time));
  const id = st.commit((d) => {
    const clip = make(d);
    const open = compAt(d, st.compPath), cd = open.root ? d : compDraft(d, open.holder);
    if (st.prefs.editorMode === 'advanced') {
      clip.start = at;
      return placeOnTop(cd, clip);
    }
    return ops.placeClip(cd, clip, { start: at }).id;
  });
  S().select([id]);
  return id;
}

export function addMockup(device) {
  // a picture or video selected in the timeline goes straight on the screen
  const st = S(), comp = compAt(st.doc, st.compPath);
  const sel = comp.clips.find((c) => c.id === st.selection[0]);
  const media = sel && ['video', 'image', 'gif'].includes(sel.kind) ? st.doc.media.find((m) => m.id === sel.mediaId) : null;
  place((d) => makeMockup(d, { device, media, duration: media ? sel.duration : 6 }).clip);
  S().notify(`${DEVICES.find(([id]) => id === device)[1]} added. ${media ? 'It shows the clip you had selected.' : 'Drop a picture or recording on it to fill its screen.'}`);
}

export function addSaasScene(id, look) {
  place((d) => makeScene(d, id, {}, look));
  S().notify(`${SAAS_SCENES.find((s) => s.id === id).name} added: change its words in the Inspector`);
}

// ---- zoom in on what happens ---------------------------------------------------------------------

/**
 * The recording a clip shows: itself, or what is on a mockup's screen. { clip: to read frames of,
 * at: where that starts in the clip, map: (x, y) of the video -> of the clip's picture }, or null.
 */
function recordingOf(clip, media, W, H) {
  if (clip.kind === 'video') return { clip, at: 0, map: (x, y) => [x, y] };
  if (clip.kind !== 'compound') return null;
  const area = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  for (const e of clip.nested?.essentials || []) {
    const r = resolveEssential(clip.nested, e);
    if (r?.entry.type !== 'media' || e.type === 'pass') continue;
    const slot = r.layer, value = clip.essentialValues?.[e.id];
    const mediaId = value?.mediaId || slot.mediaId, m = media.find((x) => x.id === mediaId);
    if (m?.type !== 'video') continue;
    const b = slot.box || { x: 0, y: 0, w: 1, h: 1 };
    const { dw, dh } = drawnSize({ ...slot, fit: 'cover' }, m, W, H); // a screen is filled, its overflow cut
    const map = (x, y) => {
      const sx = b.x + b.w / 2 + ((x - 0.5) * dw) / W, sy = b.y + b.h / 2 + ((y - 0.5) * dh) / H;
      return [(sx - area.x) / area.w, (sy - area.y) / area.h];
    };
    return { clip: { ...slot, kind: 'video', mediaId, ...(value ? { in: 0, speed: 1 } : {}), duration: Math.min(slot.duration, clip.duration, m.duration || Infinity) }, at: slot.start || 0, map };
  }
  return null;
}

const SMALL = 160;
/** What changed from frame to frame: [{ t, x, y, area }]. */
async function changesIn(clip, onProgress, signal) {
  const out = [];
  let before = null;
  for await (const f of layerFrames(clip, 0, clip.duration, 6, SMALL)) {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    onProgress?.(f.i / f.n);
    if (!f.canvas) continue;
    const { data } = f.canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, f.w, f.h);
    const now = new Float32Array(f.w * f.h);
    for (let i = 0; i < now.length; i++) now[i] = data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
    if (before) {
      let n = 0, sx = 0, sy = 0;
      for (let i = 0; i < now.length; i++) {
        if (Math.abs(now[i] - before[i]) < 14) continue;
        n++;
        sx += i % f.w;
        sy += (i / f.w) | 0;
      }
      if (n) out.push({ t: f.lt, x: (sx / n + 0.5) / f.w, y: (sy / n + 0.5) / f.h, area: n / now.length });
    }
    before = now;
  }
  return out;
}

/** The layer's picture as parts of the frame, for the zoom's edges. */
const partOfFrame = (clip, media, W, H) => {
  if (['video', 'image', 'gif', 'lottie'].includes(clip.kind)) {
    const { dw, dh } = drawnSize(clip, media.find((m) => m.id === clip.mediaId), W, H);
    return { w: dw / W, h: dh / H };
  }
  return { w: clip.box?.w || 1, h: clip.box?.h || 1 };
};

/** Zoom into a layer where something happens in it. path: its composition. Returns how many zooms. */
export async function autoZoom(id, opts = {}, { path = S().compPath, onProgress, signal } = {}) {
  const find = () => compAt(S().doc, path).clips.find((c) => c.id === id);
  const { width: W, height: H } = frameSize(S().doc.settings);
  const clip = find(), src = clip && recordingOf(clip, S().doc.media, W, H);
  if (!src) throw new Error('Select a screen recording, or a mockup with one on its screen');
  const busy = busyPoints(await changesIn(src.clip, onProgress, signal));
  if (!find()) return 0;
  const points = busy.map((p) => {
    const [x, y] = src.map(p.x, p.y);
    return { ...p, x, y, t: p.t + src.at };
  });
  if (!points.length) return 0;
  return S().commit((d) => {
    const c = compAt(d, path).clips.find((x) => x.id === id);
    return applyZooms(c, points, partOfFrame(c, d.media, W, H), opts);
  });
}

export const autoZoomTask = (id, opts) => runTask('Zoom in on activity', async (progress, signal) => {
  const n = await autoZoom(id, opts, { onProgress: progress, signal });
  S().notify(n ? `Added ${n} zoom${n === 1 ? '' : 's'}. They are ordinary keyframes: move or delete any of them.` : 'Nothing small enough to zoom in on was found', n ? undefined : 'error');
});
