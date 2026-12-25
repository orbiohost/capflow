// Product photos without their background, for the product cards of an AI video. Kiwi removes it
// (../photoCutout.js); here it is decided which photos get it, and whether what came back is good
// enough to show without anybody looking at it first. When it is not, the card shows the photo.
import sharp from 'sharp';
import { AI_CUTOUTS } from '@framity/shared/studio/aiEditor';
import { CUTOUT_MAX_BYTES, CUTOUT_MAX_PIXELS } from '@framity/shared/studio/photoCutout';

const LONGEST = 2000; // px: a card is never shown larger than this
const LOOK = 256; // px: enough to find the edges of a thing

/** The photo on the card of a product: its own first, then the scene's, and a video when there is none. */
export const photoFor = (product, scene, files) => product.files.map((f) => files.get(f)).find((f) => f?.kind === 'image') || product.files.concat(scene?.files || []).map((f) => files.get(f)).find(Boolean);

/** One thing that can stand without its background, as far as was seen. */
const alone = (seen) => !!seen && !seen.logo && (seen.alone ?? (!!seen.product && !seen.prices?.length));

/** Ids of the photos on product cards that can be cut out, in the order they are shown. */
export function photosToCut(plan, { files, prep, seen }) {
  const all = new Map(files.map((f) => [f.id, { ...prep.find((p) => p.id === f.id), ...f }]));
  const out = new Set();
  for (const scene of plan.scenes) {
    const ids = scene.type === 'product' ? [scene.product] : scene.type === 'products' ? scene.products : [];
    for (const id of ids) {
      const product = plan.facts.products.find((p) => p.id === id), f = product && photoFor(product, scene.type === 'product' ? scene : null, all);
      if (f?.kind !== 'image' || f.role !== 'photo' || f.error || !alone(seen[f.id])) continue;
      if (f.size > CUTOUT_MAX_BYTES || (f.width || 0) * (f.height || 0) > CUTOUT_MAX_PIXELS) continue;
      out.add(f.id);
    }
  }
  return [...out].slice(0, AI_CUTOUTS);
}

/**
 * The cutout, trimmed to the thing in it: { file (WebP), stands }. stands: it ran out of its photo at the
 * bottom (a person down to the knees), so it must stand at the edge of something. Null: not good
 * enough. Nothing is left, nothing was removed, or it was cut off at another side.
 */
export async function trimCutout(file) {
  const picture = sharp(file, { limitInputPixels: CUTOUT_MAX_PIXELS + 1_000_000 });
  const { width, height, hasAlpha } = await picture.metadata();
  if (!hasAlpha) return null;
  const { data, info: { width: w, height: h } } = await picture.clone().extractChannel('alpha').resize({ width: LOOK, height: LOOK, fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
  const there = (x, y) => data[y * w + x] > 40;
  let l = w, t = h, r = -1, b = -1, sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!there(x, y)) continue;
      sum++;
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
    }
  }
  const share = sum / (w * h);
  if (share < 0.01 || share > 0.96) return null;
  // how much of the thing lies on an edge of the photo
  const count = (n, at) => { let k = 0; for (let i = 0; i < n; i++) if (at(i)) k++; return k; };
  const wide = r - l + 1, high = b - t + 1;
  const left = count(h, (y) => there(0, y)) / high, right = count(h, (y) => there(w - 1, y)) / high;
  const top = count(w, (x) => there(x, 0)) / wide, bottom = count(w, (x) => there(x, h - 1)) / wide;
  if (Math.max(left, right, top) > 0.25) return null;
  // one pixel of the small picture more on each side: soft edges are not cut into
  const x0 = Math.max(0, Math.floor(((l - 1) / w) * width)), y0 = Math.max(0, Math.floor(((t - 1) / h) * height));
  const x1 = Math.min(width, Math.ceil(((r + 2) / w) * width)), y1 = Math.min(height, Math.ceil(((b + 2) / h) * height));
  const out = await picture.clone().extract({ left: x0, top: y0, width: x1 - x0, height: y1 - y0 }).resize({ width: LONGEST, height: LONGEST, fit: 'inside', withoutEnlargement: true }).webp({ quality: 88, alphaQuality: 100 }).toBuffer();
  return { file: out, stands: bottom > 0.15 };
}
