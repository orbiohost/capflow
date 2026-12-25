// Cutting the subject out of a photo with Cueito Kiwi: a person, a product, an animal, anything.
// (The free cutout of people, also for video, runs on the user's device: client engine/ai.js.)
export const CUTOUT_CREDITS = 3; // for one photo

/** What Kiwi takes. */
export const CUTOUT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const CUTOUT_MAX_BYTES = 20_000_000;
export const CUTOUT_MAX_PIXELS = 25_000_000;

/**
 * The cutout of a photo that this project already has: a media entry, or undefined. Not the ones of the
 * AI Editor: those are trimmed to the product, so they would not lie where the photo was.
 */
export const cutoutOf = (doc, mediaId) => doc.media.find((m) => m.cutoutOf === mediaId && !m.trimmed);
/** The photo a cutout was made from, while the project still has it. */
export const photoOf = (doc, mediaId) => {
  const from = doc.media.find((m) => m.id === mediaId)?.cutoutOf;
  return from ? doc.media.find((m) => m.id === from) : undefined;
};
