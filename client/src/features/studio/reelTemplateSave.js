/*
 * Admin: turn the open project into a reel template. Each video, photo or sound is either
 * "the user's clip" (it becomes a striped placeholder, or the sound slot on an audio track) or
 * "kept in the template" (the file ships with it). Everything else stays exactly as built:
 * text, effects, keyframes, transitions, Advanced layers, colour, the caption style.
 */
import { unlinkCaptions } from './db';
import { getPlayer } from './engine/player';

/** Media the admin can switch between placeholder and bundled. Fonts, Lottie etc. are always kept. */
export const SWAPPABLE = ['video', 'image', 'gif', 'audio'];

/** Which media start as placeholders: footage, photos and sound (a template is about the user's clips). */
export const defaultChoice = (media) => (SWAPPABLE.includes(media.type) ? 'user' : 'keep');

/** The template document: `userIds` are the media ids that become placeholders. */
export function templateDoc(doc, userIds) {
  const t = unlinkCaptions(structuredClone(doc));
  const drop = new Set(userIds);
  const convert = (clips) =>
    clips
      .map((c) => {
        if (c.nested) c.nested.clips = convert(c.nested.clips || []);
        if (c.bgFill?.mediaId && drop.has(c.bgFill.mediaId)) delete c.bgFill;
        if (!c.mediaId || !drop.has(c.mediaId)) return c;
        delete c.roto; // it was cut from the footage that goes
        // a sound becomes the sound slot (a placeholder on its audio track); footage a placeholder
        if (['video', 'image', 'gif', 'audio'].includes(c.kind)) {
          const media = doc.media.find((m) => m.id === c.mediaId);
          return { ...c, kind: 'placeholder', mediaId: null, in: 0, name: c.name && c.name !== media?.name ? c.name : c.kind === 'audio' ? 'Add your sound' : 'Your clip' };
        }
        return null; // anything else that used the file (a Lottie, a mask source) goes with it
      })
      .filter(Boolean);
  t.clips = convert(t.clips);
  for (const e of t.comps || []) e.nested.clips = convert(e.nested.clips || []);
  t.media = t.media.filter((m) => !drop.has(m.id));
  // captions belong to the admin's video: keep the look, drop the words if that video goes
  if (t.captions && (!t.captions.mediaId || drop.has(t.captions.mediaId))) {
    t.captions = { ...t.captions, mediaId: null, segments: [] };
    if (Array.isArray(t.captions.others)) t.captions.others = [];
  }
  delete t.thumb;
  delete t.templateSource;
  return t;
}

/** The frame in the viewer as a cover image (about 360×640 for a reel), or null. */
export function captureCover() {
  const c = getPlayer()?.canvas;
  if (!c?.width) return null;
  try {
    const k = 640 / Math.max(c.width, c.height);
    const small = document.createElement('canvas');
    small.width = Math.round(c.width * k);
    small.height = Math.round(c.height * k);
    small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
    return small.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  }
}

/** An image file the admin picked, scaled down to a cover data URL. */
export function coverFromFile(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.82));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('That image could not be read'));
    };
    img.src = url;
  });
}
