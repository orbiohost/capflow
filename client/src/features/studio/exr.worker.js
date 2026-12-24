/*
 * Reads an EXR file away from the page. In: { buffer, want: 'look' | 'picture' | 'layers' }. Out:
 *   look      { names: [layer names], crypto }           what is in the file
 *   picture   { width, height, data }                    its main picture, linear light, premultiplied
 *   layers    { tree, pictures }                         every layer, for @framity/shared/studio/psd
 * or { error }.
 */
import { cryptoObjects, openExr } from './engine/exr';

const MOST_MATTES = 24;
const srgb = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
const isDepth = (l) => l.channels.length === 1 && /^(z|depth)/i.test(l.channels[0].short);
const isColour = (l) => ['R', 'G', 'B'].every((c) => l.channels.some((x) => x.short.toUpperCase() === c || x.short.toLowerCase() === { R: 'red', G: 'green', B: 'blue' }[c]));

/** The layer that is the render itself. */
function mainLayer(layers) {
  const colours = layers.filter(isColour);
  return colours.find((l) => l.name === '') || colours.find((l) => /(^|\.)(combined|beauty|rgba?|main|final)$/i.test(l.name)) || colours[0] || layers.find((l) => l.channels.length === 1 && /^y$/i.test(l.channels[0].short)) || null;
}

/** The numbers of a layer as something to look at: colour, depth (near is white) or directions. */
function seen(l, planes, n) {
  const px = new Uint8ClampedArray(n * 4);
  if (isColour(l)) {
    const [r, g, b, a] = planes;
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const A = a ? Math.max(0, Math.min(1, a[i])) : 1, k = A > 0.001 ? 1 / A : 1; // colours are premultiplied
      px[o] = srgb(r[i] * k);
      px[o + 1] = srgb(g[i] * k);
      px[o + 2] = srgb(b[i] * k);
      px[o + 3] = A * 255;
    }
    return px;
  }
  const depth = isDepth(l), dir = /normal|vector|motion|velocity|^n$/i.test(l.name.split('.').pop()) || l.channels.some((c) => c.short.toUpperCase() === 'X');
  // positions, depths and plain values are stretched over the range they have
  let lo = Infinity, hi = -Infinity;
  for (const p of planes.slice(0, 3)) for (let i = 0; i < n; i++) if (p[i] < 1e9 && p[i] > -1e9) {
    lo = Math.min(lo, p[i]);
    hi = Math.max(hi, p[i]);
  }
  const unit = dir && lo >= -1.01 && hi <= 1.01;
  if (unit) { lo = -1; hi = 1; } else if (!depth && lo >= 0 && hi <= 1) { lo = 0; hi = 1; }
  const k = 255 / (hi - lo || 1);
  for (let i = 0, o = 0; i < n; i++, o += 4) {
    for (let c = 0; c < 3; c++) {
      const p = planes[planes.length === 1 ? 0 : c];
      px[o + c] = !p ? 0 : depth ? 255 - (Math.min(hi, p[i]) - lo) * k : (p[i] - lo) * k;
    }
    px[o + 3] = 255;
  }
  return px;
}

async function layers(exr) {
  const { width, height } = exr, n = width * height, pictures = {}, notes = [], out = [];
  const main = mainLayer(exr.layers);
  // "ViewLayer." in front of every name says nothing
  const shared = [...exr.layers, ...exr.crypto].map((l) => l.name).filter(Boolean).reduce((a, s) => { let i = 0; while (i < a.length && a[i] === s[i]) i++; return a.slice(0, i); });
  const cut = exr.layers.length > 1 ? shared.lastIndexOf('.') + 1 : 0;
  const keep = async (px) => {
    const c = new OffscreenCanvas(width, height), key = `e${Object.keys(pictures).length}`;
    c.getContext('2d').putImageData(new ImageData(px, width, height), 0, 0);
    pictures[key] = await c.convertToBlob({ type: 'image/png' });
    return key;
  };
  const box = { left: 0, top: 0, width, height, opacity: 1, blend: 'normal', kind: 'layer' };
  // the render at the bottom and on, the others over it and off
  for (const l of [...(main ? [main] : []), ...exr.layers.filter((x) => x !== main)]) {
    try {
      const planes = await exr.read(l.channels);
      out.push({ ...box, name: l.name.slice(cut) || (l === main ? 'Picture' : l.channels.map((c) => c.short).join('')), hidden: l !== main && !!main, picture: await keep(seen(l, planes, n)) });
    } catch (e) {
      notes.push(`"${l.name.slice(cut)}" was left out: ${e.message}`);
    }
  }
  for (const c of exr.crypto) {
    try {
      const { count, objects } = cryptoObjects(c, await exr.read(c.ranks.flat()), { most: MOST_MATTES });
      for (const o of objects) {
        const px = new Uint8ClampedArray(n * 4).fill(255);
        for (let i = 0; i < n; i++) px[i * 4 + 3] = o.mask[i];
        out.push({ ...box, name: `${o.name} (${c.name.slice(cut).replace(/^crypto/i, '').toLowerCase() || 'object'} matte)`, hidden: true, picture: await keep(px) });
      }
      if (count > objects.length) notes.push(`${c.name.slice(cut)} has ${count} mattes: the ${objects.length} largest are here`);
    } catch (e) {
      notes.push(`"${c.name.slice(cut)}" was left out: ${e.message}`);
    }
  }
  return { tree: { width, height, layers: out, notes }, pictures };
}

onmessage = async ({ data: { buffer, want } }) => {
  try {
    const exr = openExr(buffer);
    if (want === 'look') return postMessage({ names: exr.layers.map((l) => l.name), crypto: exr.crypto.length });
    if (want === 'layers') return postMessage(await layers(exr));
    const l = mainLayer(exr.layers);
    if (!l) return postMessage({ none: true });
    const n = exr.width * exr.height, planes = await exr.read(l.channels.slice(0, 4)), data = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) data[i * 4 + c] = c === 3 ? (planes[3] ? Math.max(0, Math.min(1, planes[3][i])) : 1) : Math.max(0, Math.min(65504, planes[planes.length < 3 ? 0 : c][i] || 0));
    return postMessage({ width: exr.width, height: exr.height, data }, [data.buffer]);
  } catch (e) {
    return postMessage({ error: e.message || String(e) });
  }
};
