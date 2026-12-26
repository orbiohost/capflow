// The small picture inside a graphic (a face, a logo). It is kept in the project itself as a data
// address, so it is there on every device; here it becomes something the canvas can draw.
const ready = new Map(); // address -> Image, or a promise while it loads
const SAFE = /^data:image\/(png|jpeg|webp);base64,/;

export function loadPhoto(src) {
  if (!SAFE.test(src || '') || typeof Image === 'undefined') return null;
  const had = ready.get(src);
  if (had) return had instanceof Promise ? had : null;
  if (ready.size > 60) ready.clear();
  const img = new Image();
  const job = new Promise((done) => { img.onload = () => { ready.set(src, img); done(); }; img.onerror = () => { ready.delete(src); done(); }; img.src = src; });
  ready.set(src, job);
  return job;
}
/** The picture when it can be drawn now, or null (then it is on its way). */
export function photoOf(src) {
  const had = ready.get(src);
  if (had && !(had instanceof Promise)) return had;
  if (src) loadPhoto(src);
  return null;
}

/** A picked picture file, cut to a square of at most `size` px. */
export async function makePhoto(file, size = 256) {
  const bmp = await createImageBitmap(file), s = Math.min(bmp.width, bmp.height), px = Math.min(size, s);
  const c = document.createElement('canvas');
  c.width = c.height = px;
  c.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, px, px);
  bmp.close?.();
  const web = c.toDataURL('image/webp', 0.85);
  return web.startsWith('data:image/webp') ? web : c.toDataURL('image/jpeg', 0.85);
}
