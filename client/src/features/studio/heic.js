// HEIC / HEIF photos (iPhone default). Only Safari decodes these natively, so other browsers
// fall back to a WASM build of libheif. It's large, so it's only loaded when a HEIC shows up.
import { isSvgFile } from './formats';

export const isHeicFile = (file) => /^image\/hei[cf]/.test(file.type || '') || /\.hei[cf]$/i.test(file.name || '');

export async function heicBitmap(blob) {
  const { heicTo } = await import('heic-to/next');
  return heicTo({ blob, type: 'bitmap' });
}

// SVGs with no width / height of their own are drawn at this size
const SVG_DEFAULT_SIDE = 1024;
// and small SVG icons are drawn bigger, so they stay sharp when scaled up on the canvas
const SVG_MIN_SIDE = 1024;

/**
 * Decode through an <img>: Chrome's createImageBitmap() refuses SVG files, and some formats
 * (ICO, odd JPEG variants) only load this way. SVGs are drawn at a useful size.
 */
async function bitmapViaImg(blob, svg) {
  // an SVG blob without its type is not rendered as SVG by <img>
  const source = svg && !/svg/.test(blob.type) ? new Blob([blob], { type: 'image/svg+xml' }) : blob;
  const url = URL.createObjectURL(source);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    let w = img.naturalWidth, h = img.naturalHeight;
    if (svg) {
      if (!w || !h) w = h = SVG_DEFAULT_SIDE;
      const k = Math.max(1, SVG_MIN_SIDE / Math.max(w, h));
      w = Math.round(w * k);
      h = Math.round(h * k);
    }
    if (!w || !h) throw new Error('empty image');
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    const bitmap = await createImageBitmap(c);
    c.width = c.height = 0;
    return bitmap;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** createImageBitmap that also handles HEIC in Chrome / Edge / Firefox, and SVG everywhere. */
export async function decodeAnyImage(file) {
  const svg = isSvgFile(file);
  if (svg) return bitmapViaImg(file, true);
  try {
    return await createImageBitmap(file);
  } catch (err) {
    if (isHeicFile(file)) return heicBitmap(file);
    try {
      return await bitmapViaImg(file, false);
    } catch {
      throw err;
    }
  }
}
