// Cutting the subject out of a photo with Cueito Kiwi: a person, a product, an animal, anything.
// (The free cutout of people, also for video, runs on the user's device: client engine/ai.js.)
export const CUTOUT_MINUTES = 0.25; // AI minutes for one photo

/** What Kiwi takes. */
export const CUTOUT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const CUTOUT_MAX_BYTES = 20_000_000;
export const CUTOUT_MAX_PIXELS = 25_000_000;

/** The cutout of a photo that this project already has: a media entry, or undefined. */
export const cutoutOf = (doc, mediaId) => doc.media.find((m) => m.cutoutOf === mediaId);
/** The photo a cutout was made from, while the project still has it. */
export const photoOf = (doc, mediaId) => {
  const from = doc.media.find((m) => m.id === mediaId)?.cutoutOf;
  return from ? doc.media.find((m) => m.id === from) : undefined;
};
