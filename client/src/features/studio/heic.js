// HEIC / HEIF photos (iPhone default). Only Safari decodes these natively, so other browsers
// fall back to a WASM build of libheif. It's large, so it's only loaded when a HEIC shows up.

export const isHeicFile = (file) => /^image\/hei[cf]/.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '');

export async function heicBitmap(blob) {
  const { heicTo } = await import('heic-to/next');
  return heicTo({ blob, type: 'bitmap' });
}

/** createImageBitmap that also handles HEIC in Chrome / Edge / Firefox. */
export async function decodeAnyImage(file) {
  try {
    return await createImageBitmap(file);
  } catch (err) {
    if (!isHeicFile(file)) throw err;
    return heicBitmap(file);
  }
}
