/* Images, GIFs, Lottie animations and fonts the renderer needs synchronously, loaded ahead. */
import { getGif, getImage, getBlob } from '../media';
import { captionFontSpecs } from './captionRender';
import { designFontSpecs } from '@/features/motion/engine/renderDesign';
import { getDesign, loadDesigns } from '@/features/motion/registry';
import { captionStyle } from '../captions';
import { loadEmojiImage } from '../emoji';
import { loadGoogleFont } from '@/features/brand/fonts';
import { motionFonts } from './motion';
import { loadMapData, mapData } from './mapData';

const images = new Map();
const gifs = new Map();
const lotties = new Map();
const pending = new Map();
const loadedFonts = new Set();
let lottieLib = null;

function walk(clips, fn) {
  for (const c of clips) {
    fn(c);
    if (c.nested) walk(c.nested.clips, fn);
  }
}

async function loadLottie(mediaId) {
  lottieLib ||= (await import('lottie-web')).default;
  const blob = await getBlob(mediaId);
  if (!blob) return null;
  const data = JSON.parse(await blob.text());
  const canvas = document.createElement('canvas');
  canvas.width = data.w || 512;
  canvas.height = data.h || 512;
  const ctx = canvas.getContext('2d');
  const anim = lottieLib.loadAnimation({
    renderer: 'canvas',
    loop: false,
    autoplay: false,
    animationData: data,
    rendererSettings: { context: ctx, clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' },
  });
  await new Promise((resolve) => {
    if (anim.isLoaded) resolve();
    else {
      anim.addEventListener('DOMLoaded', resolve);
      setTimeout(resolve, 3000);
    }
  });
  return { anim, canvas, fr: data.fr || 30, frames: Math.max(1, (data.op || 60) - (data.ip || 0)) };
}

function load(map, key, loader, onChange) {
  if (map.has(key) || pending.has(key)) return pending.get(key) || Promise.resolve();
  const p = loader(key)
    // nothing yet (the file is still downloading): not remembered, so the next look tries again
    .then((v) => v != null && map.set(key, v))
    .catch((e) => console.warn('[studio] asset failed', key, e))
    .finally(() => {
      pending.delete(key);
      onChange?.();
    });
  pending.set(key, p);
  return p;
}

/** Start loading everything the document uses; resolves when all of it is ready. */
export function ensureAssets(doc, onChange) {
  const jobs = [];
  const fonts = new Set();
  walk(doc.clips, (c) => {
    if (c.kind === 'sticker' && c.sticker?.type === 'emoji' && c.sticker.value) jobs.push(load(images, emojiKey(c.sticker.value), () => loadEmojiImage(c.sticker.value).catch(() => null), onChange));
    if (c.kind === 'motion') {
      for (const f of motionFonts(c.motion)) fonts.add(f);
      if ((c.motion?.type === 'map' || c.motion?.type === 'region') && !mapData()) jobs.push(loadMapData().then(() => onChange?.(), () => {}));
      return;
    }
    if (!c.mediaId && c.kind !== 'text') return;
    if (c.kind === 'image') jobs.push(load(images, c.mediaId, getImage, onChange));
    if (c.kind === 'gif') jobs.push(load(gifs, c.mediaId, getGif, onChange));
    if (c.kind === 'lottie') jobs.push(load(lotties, c.mediaId, loadLottie, onChange));
    if (c.bgFill?.type === 'image' && c.bgFill.mediaId) jobs.push(load(images, c.bgFill.mediaId, getImage, onChange));
    if (c.kind === 'text') fonts.add(`${c.text.italic ? 'italic ' : ''}${c.text.weight || 700} 40px "${c.text.font}"`);
  });
  if (doc.captions?.segments?.length || doc.captions?.others?.length) {
    const sample = [...(doc.captions.segments || []), ...(doc.captions.others || []).flatMap((t) => t.segments || [])].slice(0, 3).map((x) => x.text).join(' ');
    for (const spec of captionFontSpecs(doc.captions.style, sample)) fonts.add(spec);
    // a Design Studio style needs its design before preview or export can draw it
    const designId = doc.captions.style?.designId;
    if (designId && !getDesign(designId)) {
      jobs.push(loadDesigns().then(async () => {
        const design = getDesign(designId);
        if (design) await Promise.all(designFontSpecs(design, captionStyle(doc.captions.style)).map((f) => document.fonts.load(f).catch(() => {})));
        onChange?.();
      }));
    }
  }
  for (const f of fonts) {
    if (loadedFonts.has(f) || typeof document === 'undefined') continue;
    jobs.push(
      document.fonts
        .load(f)
        .then(() => {
          loadedFonts.add(f);
          onChange?.();
        })
        .catch(() => {}),
    );
  }
  return Promise.all(jobs);
}

export const assetImage = (id) => images.get(id) || null;
export const emojiKey = (unicode) => `emoji:${unicode}`;
export const assetGif = (id) => gifs.get(id) || null;

/** The Lottie frame at time t (seconds from the clip start), drawn into its canvas. */
export function assetLottie(id, t) {
  const l = lotties.get(id);
  if (!l) return null;
  const frame = (t * l.fr) % l.frames;
  l.anim.goToAndStop(frame, true);
  return l.canvas;
}

export function forgetAsset(id) {
  images.delete(id);
  gifs.delete(id);
  lotties.get(id)?.anim.destroy();
  lotties.delete(id);
}

/** Register uploaded fonts and Google Fonts named in the project. */
export async function registerFonts(fonts = []) {
  for (const f of fonts) {
    try {
      if (f.kind === 'custom' && f.mediaId) {
        const key = `custom:${f.family}`;
        if (loadedFonts.has(key)) continue;
        const blob = await getBlob(f.mediaId);
        if (!blob) continue;
        const face = new FontFace(f.family, await blob.arrayBuffer());
        await face.load();
        document.fonts.add(face);
        loadedFonts.add(key);
      } else if (f.kind === 'google') {
        await loadGoogleFont(f.family);
      }
    } catch (e) {
      console.warn('[studio] font failed', f.family, e);
    }
  }
}
