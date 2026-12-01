/*
 * 3D Camera Tracker (After Effects): analyse a video layer, solve the real camera's motion
 * (engine/track/sfm.js) and add a Camera layer that moves the same way, so 3D layers stick to the
 * scene. The solved 3D track points stay on the footage layer (clip.track3d) and show in the viewer
 * while it is selected: pick some, then create a Null, Text or Solid lying on them.
 */
import { useStudio } from '../store';
import { frameSize, makeClip } from '../model';
import { runTask } from '../actions';
import { solveCameraOffThread, trackFeatures } from '../engine/track/analyze';
import { planeThrough, toComp } from '../engine/track/sfm';
import { commitComp, compAt, newLayer, placeOnTop } from './comp';
import { drawnSize } from './tracking';

const S = useStudio.getState;

export async function cameraTrack(clipId) {
  const st = S();
  const comp = compAt(st.doc, st.compPath);
  const clip = comp.clips.find((c) => c.id === clipId);
  if (!clip || clip.kind !== 'video') return S().notify('Select a video layer to track the camera', 'error');
  const media = st.doc.media.find((m) => m.id === clip.mediaId);
  const { width: W, height: H } = frameSize(st.doc.settings);
  const fps = st.doc.settings.fps || 30;
  await runTask('3D Camera Tracker', async (progress, signal) => {
    progress(0, 'Tracking features');
    const tr = await trackFeatures(clip, { from: 0, to: clip.duration, fps, signal, onProgress: (p) => progress(p * 0.45, 'Tracking features') });
    if (tr.tracks.length < 30) throw new Error('Not enough detail to track in this clip (it needs texture: edges, corners, surfaces)');
    progress(0.45, 'Solving the camera');
    const sol = await solveCameraOffThread(tr.tracks, tr.lts.length, tr.w, tr.h, (p) => progress(0.45 + p * 0.5, 'Solving the camera'), signal);
    if (!sol) throw new Error('The camera could not be solved. Clips with some camera movement and a lot of visible detail work best.');
    // the lens in comp pixels: the footage as drawn in the comp (fit, no layer scale)
    const { dw } = drawnSize(clip, media, W, H);
    const zoom = sol.f * (dw / tr.w) * (clip.transform?.scale || 1);
    const { cams, points } = toComp(sol, { W, H, zoom });
    const solved = cams.filter(Boolean).length;
    let camId = null;
    commitComp(comp.path, (cd, c) => {
      camId = newLayer(cd, c, 'camera', null, { W, H });
      const cam = cd.clips.find((x) => x.id === camId);
      cam.name = `3D Tracker Camera`;
      cam.start = clip.start;
      cam.duration = clip.duration;
      cam.cam = { ...cam.cam, zoom, twoNode: 0 };
      const keys = { x: [], y: [], z: [], rx: [], ry: [], rotation: [] };
      cams.forEach((p, i) => {
        if (!p) return;
        const t = tr.lts[i];
        keys.x.push({ t, v: (p.pos[0] - W / 2) / W, ease: 'linear' });
        keys.y.push({ t, v: (p.pos[1] - H / 2) / H, ease: 'linear' });
        keys.z.push({ t, v: p.pos[2], ease: 'linear' });
        keys.rx.push({ t, v: p.rx, ease: 'linear' });
        keys.ry.push({ t, v: p.ry, ease: 'linear' });
        keys.rotation.push({ t, v: p.rz, ease: 'linear' });
      });
      cam.keyframes = keys;
      const src = cd.clips.find((x) => x.id === clipId);
      const r = (v) => Math.round(v * 10) / 10;
      src.track3d = { cameraId: camId, fov: sol.fov, error: sol.error, points: points.filter(Boolean).map((p) => p.map(r)) };
    });
    S().select([clipId]);
    S().notify(`Camera solved on ${solved} of ${cams.length} frames (lens ≈ ${Math.round(sol.fov)}°, error ${sol.error.toFixed(2)} px${sol.tripod ? ', tripod pan' : ''}). With the clip selected, click track points in the viewer, then Track → Create.`);
  });
}

/** A Null, Text or Solid lying on the chosen 3D track points (a plane through them). */
export function createAtTrackPoints(clipId, kind) {
  const st = S();
  const comp = compAt(st.doc, st.compPath);
  const clip = comp.clips.find((c) => c.id === clipId);
  const ids = st.trackPick?.clipId === clipId ? st.trackPick.ids : [];
  const pts = ids.map((i) => clip?.track3d?.points[i]).filter(Boolean);
  if (!pts.length) return S().notify('Click track points in the viewer first (Shift adds more)', 'error');
  const { width: W, height: H } = frameSize(st.doc.settings);
  const plane = planeThrough(pts);
  const id = commitComp(comp.path, (cd, c) => {
    const fields = {
      null: { name: 'Track Null' },
      text: { name: 'Track Text', text: { content: 'Text', size: 120 } },
      solid: { name: 'Track Solid', shape: { type: 'rect', fill: '#ff6b35', w: 400, h: 400 } },
    }[kind];
    const layer = makeClip(kind === 'solid' ? 'shape' : kind, {
      ...fields, threeD: true, start: clip.start, duration: clip.duration,
      transform: { x: (plane.centre[0] - W / 2) / W, y: (plane.centre[1] - H / 2) / H, z: plane.centre[2], scale: 1, rotation: pts.length >= 3 ? plane.rz : 0, rx: pts.length >= 3 ? plane.rx : 0, ry: pts.length >= 3 ? plane.ry : 0, opacity: 1, flipH: false, flipV: false, ax: 0, ay: 0 },
    });
    return placeOnTop(cd, layer);
  });
  useStudio.setState({ trackPick: null });
  if (id) S().select([id]);
}
