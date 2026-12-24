/*
 * Long work an AI assistant asks this editor for: tracking, stabilizing, cutting out, removing an
 * object, captions, beats. It can take minutes and an assistant's call can't wait that long, so the
 * call gets the result when it is quick, else the id of the running work to ask about later. The
 * user sees it with its progress bar, like work they started, and can stop it there.
 */
import { useStudio } from '../store';
import { clipEnd, uid } from '../model';
import * as ops from '../ops';
import { placeOnTop } from '@framity/shared/studio/layers';
import { compAt } from '../advanced/comp';
import { transcriptOf } from '../captions';

const S = useStudio.getState;
const WAIT = 40_000; // the server gives up on an answer after 55 s

const tracking = () => import('../advanced/tracking');

/** Hits in the sound of a clip, in the time of its timeline; as markers and cuts when asked for. */
async function beats(clip, e, path) {
  const { detectBeats } = await import('../engine/audio');
  const { getAudioBuffer } = await import('../media');
  const buf = await getAudioBuffer(clip.mediaId);
  if (!buf) throw new Error('There is no sound in this clip');
  const from = clip.in, to = clip.in + clip.duration * clip.speed;
  const times = detectBeats(buf, e.sensitivity || 1.4).filter((s) => s >= from && s <= to).map((s) => Math.round((clip.start + (s - clip.in) / clip.speed) * 1000) / 1000);
  let cuts = 0;
  if (times.length && !path.length && (e.markers || e.cut)) {
    S().commit((d) => {
      d.markers ||= [];
      if (e.markers) for (const time of times) d.markers.push({ id: uid('mk_'), time, label: 'Beat', color: '#ffd60a' });
      const main = d.tracks.find((t) => t.main);
      if (e.cut && main) {
        for (const time of times) {
          const piece = d.clips.find((c) => c.trackId === main.id && !c.locked && time > c.start + 0.15 && time < clipEnd(c) - 0.15);
          if (piece) (ops.splitAt(d, time, [piece.id]), cuts++);
        }
      }
    });
  }
  return { beats: times.slice(0, 500), count: times.length, ...(e.markers ? { markers: times.length } : {}), ...(e.cut ? { cuts } : {}) };
}

const OPS = {
  point: async (e, job) => (await tracking()).trackMotion(e.clip_id, false, job),
  two_points: async (e, job) => (await tracking()).trackMotion(e.clip_id, true, job),
  corner_pin: async (e, job) => (await tracking()).trackCornerPin(e.clip_id, e.target, job),
  stabilize: async (e, job) => (await tracking()).warpStabilize(e.clip_id, e.smoothness ?? 50, job, { method: e.method || 'move', rolling: e.rolling || 0 }),
  rolling_shutter: async (e, job) => (await tracking()).repairRollingShutter(e.clip_id, e.rolling || 50, job),
  face_mask: async (e, job) => (await tracking()).faceTrack(e.clip_id, 'outline', job),
  face_points: async (e, job) => (await tracking()).faceTrack(e.clip_id, 'features', job),
  cut_out: async (e, job) => (await import('../advanced/roto')).runRoto(e.clip_id, job, e.without),
  mask: async (e, job) => (await tracking()).trackMask(e.clip_id, e.masks || e.mask, job, { bend: !!e.bend, front: !!e.front, pin: e.target || (e.solid ? 'new' : null) }),
  camera: async (e, job) => (await import('../advanced/camtrack')).cameraTrack(e.clip_id, job),
  depth: async (e, job) => (await import('../advanced/aiVideo')).depthMap(e.clip_id, e.effect || null, job),
  upscale: async (e, job) => (await import('../advanced/aiVideo')).upscaleLayer(e.clip_id, e.times || 2, job),
  fill: async (e, job) => (await import('../advanced/fillLayer')).contentAwareFill(e.clip_id, e.mask, { method: e.method, from: e.from, to: e.to }, job),
  captions: async (e, job) => {
    const { generateFor } = await import('../captionJobs');
    const out = await generateFor(e.media, { lang: e.lang, writing: e.writing }, job);
    const made = transcriptOf(S().doc.captions, e.media);
    return { ...out, segments: made?.segments?.length || 0, language: made?.language };
  },
  // on the project's timeline, whatever composition the user has open
  figma: async (e) => {
    const { figmaToken, importFigma } = await import('../figmaImport');
    const token = figmaToken();
    if (!token) throw new Error('There is no Figma token in this browser. Ask the user to choose File > Import from Figma in the editor once: it asks for the token and keeps it there');
    let ids = [];
    const out = await importFigma(e.link, token, {
      start: e.start, duration: e.duration,
      add: (clips, start) => useStudio.getState().commit((d) => {
        const group = clips.length > 1 ? uid('g_') : null;
        for (const c of clips) placeOnTop(d, Object.assign(c, { start, groupId: group }));
        ids = clips.map((c) => c.id);
      }),
    });
    return { ...out, ids };
  },
};

const running = new Map(); // id -> { label, progress, step, promise, out | error }

async function answerOf(id) {
  const w = running.get(id);
  if (!w) throw new Error('That work is not running here any more: its editor was closed or reloaded. Look at the project for what it made, or start it again');
  await Promise.race([w.promise, new Promise((r) => setTimeout(r, WAIT))]);
  if (w.error) throw new Error(w.error);
  if (w.out) return w.out;
  return { running: true, work_id: id, progress: Math.round((w.progress || 0) * 100), ...(w.step ? { step: w.step } : {}) };
}

/** Start it. `save` puts what it changed into the account. */
export function startWork(e, save) {
  const path = e.comp_id ? [e.comp_id] : [];
  const w = { progress: 0 };
  const job = { path, time: Number.isFinite(e.time) ? e.time : undefined, points: e.points, onProgress: (p, step) => Object.assign(w, { progress: p, ...(step ? { step } : {}) }) };
  const act = async () => {
    if (e.op === 'beats') {
      const clip = compAt(S().doc, path).clips.find((c) => c.id === e.clip_id);
      if (!clip) throw new Error('That clip is gone');
      return beats(clip, e, path);
    }
    if (!OPS[e.op]) throw new Error(`Unknown work ${e.op}`);
    const { select: _screenOnly, ...out } = (await OPS[e.op](e, job)) || {};
    return out;
  };
  w.promise = act().then(async (out) => (w.out = { ...out, ...(await save()) })).catch((err) => (w.error = err?.name === 'AbortError' ? 'The user stopped it' : err?.message || 'failed'));
  const id = uid('work_');
  for (const [k, old] of running) if (running.size > 20 && (old.out || old.error)) running.delete(k);
  running.set(id, w);
  return answerOf(id);
}

/** What became of work started before: its result, or how far it is. */
export const checkWork = (e) => answerOf(String(e.work_id));
