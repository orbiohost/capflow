/*
 * Cut out a photo: the server removes the background of any picture (server lib/photoCutout.js), and the
 * clip shows the cutout from then on. The photo stays in the project, so going back is free, and
 * so is cutting it out again.
 */
import { api } from '@/lib/api';
import { CUTOUT_MAX_BYTES, CUTOUT_MAX_PIXELS, CUTOUT_TYPES, cutoutOf, photoOf } from '@framity/shared/studio/photoCutout';
import { runTask } from './actions';
import { getBlob, importFile } from './media';
import * as ops from './ops';
import { findClip } from './scope';
import { useOpenStudio as useStudio } from './store';

const S = () => useStudio.getState();
const mediaOf = (id) => S().doc?.media.find((m) => m.id === id);

/** The clip gets another picture, with everything done to it. entry: also new in the project. One undo. */
function show(clipId, media, entry) {
  S().commit((d) => {
    if (entry) d.media.push(entry);
    const clip = findClip(d, clipId);
    if (!clip) return;
    const old = d.media.find((m) => m.id === clip.mediaId) || null;
    if (d.clips.includes(clip)) ops.replaceSource(d, clipId, media, old);
    else clip.mediaId = media.id;
    clip.cutout = false; // the cutout of people would only take more away
  });
}

/** The photo as Kiwi takes it: other formats and very large ones are drawn again. */
async function ready(blob) {
  const bmp = await createImageBitmap(blob);
  const { width, height } = bmp;
  try {
    if (CUTOUT_TYPES.includes(blob.type) && blob.size <= CUTOUT_MAX_BYTES && width * height <= CUTOUT_MAX_PIXELS) return blob;
    const k = Math.min(1, Math.sqrt((CUTOUT_MAX_PIXELS * 0.98) / (width * height)));
    const c = document.createElement('canvas');
    c.width = Math.floor(width * k);
    c.height = Math.floor(height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise((r) => c.toBlob(r, 'image/webp', 0.92));
    c.width = c.height = 0;
    if (!out || out.size > CUTOUT_MAX_BYTES) throw new Error('This photo is too large to cut out');
    return out;
  } finally {
    bmp.close();
  }
}

async function ask(photo, title, signal, progress) {
  let r = await api(`/api/studio/cutout?title=${encodeURIComponent(title || '')}`, { method: 'POST', headers: { 'Content-Type': photo.type }, body: photo, signal });
  while (r.running) {
    if (signal.aborted) throw new Error('Stopped');
    progress(Math.max(0.2, (r.progress || 0) / 100));
    r = await api(`/api/studio/cutout/work/${encodeURIComponent(r.work_id)}`, { signal });
  }
  const res = await fetch(`/api/studio/cutout/${encodeURIComponent(r.id)}/file`, { credentials: 'same-origin', signal });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'The cutout could not be loaded');
  return res.blob();
}

const working = new Set(); // photos on their way

/** Cut out the photo of a clip. */
export async function cutOutClip(clipId) {
  const clip = findClip(S().doc, clipId), media = clip && mediaOf(clip.mediaId);
  if (clip?.kind !== 'image' || !media) return S().notify('Select a photo first', 'error');
  if (clip.locked || S().doc.tracks.find((x) => x.id === clip.trackId)?.locked) return S().notify('That clip is locked', 'error');
  if (media.cutoutOf) return S().notify('This photo is cut out already');
  const made = cutoutOf(S().doc, media.id);
  if (made) return show(clipId, made);
  if (working.has(media.id)) return S().notify('This photo is being cut out already');
  working.add(media.id);
  const project = S().doc.id;
  try {
    await runTask('Cutting out the photo', async (progress, signal) => {
      progress(0.1);
      const blob = await getBlob(media.id);
      if (!blob) throw new Error('This photo is not on this device yet');
      const cut = await ask(await ready(blob), S().doc.name, signal, progress);
      progress(0.9);
      const entry = await importFile(new File([cut], `${media.name.replace(/\.[^.]+$/, '')} cutout.webp`, { type: 'image/webp' }), media.folder || '');
      if (S().doc?.id !== project) return; // another project was opened meanwhile
      entry.cutoutOf = media.id;
      // the clip may show something else by now: then the cutout only waits in the Media panel
      const same = findClip(S().doc, clipId)?.mediaId === media.id;
      show(same ? clipId : null, entry, entry);
      S().notify(same ? 'The background is gone. Put anything behind it' : 'The cutout is in the Media panel');
    });
  } finally {
    working.delete(media.id);
  }
}

/** The photo with its background again. */
export function putBackgroundBack(clipId) {
  const clip = findClip(S().doc, clipId), photo = clip && photoOf(S().doc, clip.mediaId);
  if (photo) show(clipId, photo);
}
