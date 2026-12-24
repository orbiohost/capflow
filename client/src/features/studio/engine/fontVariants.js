/*
 * The same font set up differently: width, slant and other axes of a variable font, any weight in
 * between (550), and the font's own extras (ligatures, old-style numbers, alternates…).
 *
 * A canvas can't be told any of that, but a font face can. So a text that asks for it is drawn with a
 * second family ("Roboto Flex~wdth151"), made from the same font files with those settings. Until its
 * files are in, the plain font shows; a render waits for them (textFontsReady).
 *
 *   text.axes = { wdth: 120, slnt: -8 }      weight stays in text.weight
 *   text.features = { dlig: 1, liga: 0 }     OpenType features, on or off
 */
import { bumpFontEpoch } from './textLayout';

// (loaded when first needed: the text drawing code also runs outside the browser, for the assistants' catalogue)
const brand = () => import('@/features/brand/fonts');
const getBlob = async (id) => (await import('../media')).getBlob(id);

const customFiles = new Map(); // family -> media id, of fonts uploaded to the project
export const rememberFontFile = (family, mediaId) => customFiles.set(family, mediaId);

let axisData = null;
const googleAxes = () => (axisData ||= import('@/features/brand/googleAxes.json').then((m) => m.default || m).catch(() => ({ names: {}, fonts: {} })));

const customAxes = new Map();
/** The axes a font can be set to: [{ tag, name, min, max, def }], none for a font that isn't variable. */
export async function fontAxes(family) {
  const { names, fonts } = await googleAxes();
  if (!customFiles.has(family)) return Object.entries(fonts[family] || {}).map(([tag, [min, max, def]]) => ({ tag, name: names[tag] || tag, min, max, def }));
  if (!customAxes.has(family)) {
    customAxes.set(family, (async () => {
      const [fk, blob] = await Promise.all([import('fontkit'), getBlob(customFiles.get(family))]);
      const f = (fk.default || fk).create(new Uint8Array(await blob.arrayBuffer()));
      const list = Object.entries((f.fonts ? f.fonts[0] : f).variationAxes || {});
      return list.map(([tag, a]) => ({ tag, name: names[tag] || a.name || tag, min: a.min, max: a.max, def: a.default }));
    })().catch(() => []));
  }
  return customAxes.get(family);
}

const TAG = /^[A-Za-z0-9]{4}$/;
const clean = (o) => Object.entries(o || {}).filter(([k, v]) => TAG.test(k) && Number.isFinite(Number(v))).sort(([a], [b]) => (a < b ? -1 : 1));

/** What sets this text's font apart from the plain one, or '' when nothing does. */
export function variantKey(s) {
  const axes = clean(s.axes).filter(([k]) => k !== 'wght' && k !== 'ital'), features = clean(s.features);
  const between = s.anyWeight || (s.weight || 700) % 100 !== 0;
  if (!axes.length && !features.length && !between) return '';
  return `${axes.map(([k, v]) => k + v).join(',')}${features.length ? `+${features.map(([k, v]) => k + v).join(',')}` : ''}${between ? '@any' : ''}`;
}

/** The faces of a Google stylesheet: [{ url, weight, style, range }] */
const facesOf = (css) => [...css.matchAll(/@font-face\s*{([^}]*)}/g)].map(([, body]) => {
  const get = (k) => body.match(new RegExp(`${k}:\\s*([^;]+);`))?.[1].trim();
  return { url: body.match(/url\(([^)]+)\)/)?.[1].replace(/["']/g, ''), weight: get('font-weight') || '400', style: get('font-style') || 'normal', range: get('unicode-range') };
}).filter((f) => f.url);

const byTag = ([a], [b]) => (/[a-z]/.test(a[0]) === /[a-z]/.test(b[0]) ? (a < b ? -1 : 1) : /[a-z]/.test(a[0]) ? -1 : 1);

/** The Google stylesheet that has these axes in full (weight included), or the family's ordinary one. */
export async function googleSheet(family, axes) {
  const { googleFontCatalog, googleFontUrl } = await brand();
  const [{ fonts }, cat] = await Promise.all([googleAxes(), googleFontCatalog().catch(() => null)]);
  const known = cat?.byFamily.get(family.toLowerCase());
  const all = fonts[known?.family || family];
  if (!all) return googleFontUrl(known?.family || family, known?.variants);
  const want = Object.entries(all).filter(([k]) => k === 'wght' || axes.some(([t]) => t === k)).map(([k, [min, max]]) => [k, `${min}..${max}`]);
  if (!want.length) return googleFontUrl(known?.family || family, known?.variants);
  const italic = known?.variants.some((v) => v.endsWith('i'));
  if (italic) want.push(['ital', '']);
  want.sort(byTag);
  const row = (i) => want.map(([k, v]) => (k === 'ital' ? i : v)).join(',');
  return `https://fonts.googleapis.com/css2?family=${encodeURIComponent(known?.family || family).replace(/%20/g, '+')}:${want.map(([k]) => k).join(',')}@${italic ? `${row(0)};${row(1)}` : row(0)}&display=swap`;
}

const variants = new Map(); // family + key -> { name, ready, loading: Promise, texts }

async function makeFaces(name, family, s) {
  const axes = clean(s.axes).filter(([k]) => k !== 'wght' && k !== 'ital'), features = clean(s.features);
  const how = {
    ...(axes.length ? { variationSettings: axes.map(([k, v]) => `"${k}" ${Number(v)}`).join(', ') } : {}),
    ...(features.length ? { featureSettings: features.map(([k, v]) => `"${k}" ${Number(v)}`).join(', ') } : {}),
  };
  if (customFiles.has(family)) {
    const blob = await getBlob(customFiles.get(family));
    const wght = (await fontAxes(family)).find((a) => a.tag === 'wght');
    document.fonts.add(new FontFace(name, await blob.arrayBuffer(), { ...how, ...(wght ? { weight: `${wght.min} ${wght.max}` } : {}) }));
    return;
  }
  const css = await fetch(await googleSheet(family, axes)).then((r) => {
    if (!r.ok) throw new Error(`stylesheet ${r.status}`);
    return r.text();
  });
  for (const f of facesOf(css)) {
    document.fonts.add(new FontFace(name, `url(${f.url})`, { ...how, weight: f.weight, style: f.style.startsWith('italic') ? 'italic' : 'normal', ...(f.range ? { unicodeRange: f.range } : {}) }));
  }
}

function variant(s, key) {
  const id = `${s.font}~${key}`;
  let v = variants.get(id);
  if (!v) {
    if (variants.size > 400) for (const [k, old] of variants) if (old.ready) { variants.delete(k); break; }
    v = { name: id.replace(/["\\]/g, ''), ready: false, seen: '' };
    v.loading = makeFaces(v.name, s.font, s).catch((e) => {
      v.failed = true;
      console.warn('[studio] font settings failed', id, e);
    });
    variants.set(id, v);
  }
  return v;
}

/** Load what `text` in style `s` needs. Resolves when it can be drawn. */
async function loadFor(s, key, text) {
  const v = variant(s, key);
  await v.loading;
  if (v.failed) return;
  await document.fonts.load(`${s.italic ? 'italic ' : ''}${s.weight || 700} 40px "${v.name}"`, text || 'A').catch(() => null);
  if (!v.ready) {
    v.ready = true;
    bumpFontEpoch();
  }
}

/** The family name to draw text style `s` with: its own font, or that font with its settings. */
export function familyFor(s) {
  if (typeof document === 'undefined') return s.font;
  const key = variantKey(s);
  if (!key) return s.font;
  const v = variant(s, key);
  if (!v.ready && !v.asked) {
    v.asked = true;
    loadFor(s, key, s.content);
  }
  return v.ready ? v.name : s.font;
}

/** Every font setting the project's texts use, loaded: for a render, which can't show the plain font first. */
export async function textFontsReady(doc) {
  const jobs = [];
  const walk = (clips) => {
    for (const c of clips || []) {
      if (c.nested) walk(c.nested.clips);
      if (c.kind !== 'text' || !c.text) continue;
      const base = { ...c.text, anyWeight: !!(c.keyframes?.['text.weight']?.length || c.expr?.['text.weight']) };
      const words = [c.text.content, ...(c.keyframes?.['text.content'] || []).map((k) => k.v)].join(' ');
      for (const r of [{}, ...(c.text.runs?.list || [])]) {
        const s = runFont(base, r);
        const key = variantKey(s);
        if (key) jobs.push(loadFor(s, key, `${words}${words.toUpperCase()}`));
      }
    }
  };
  walk(doc.clips);
  for (const c of doc.comps || []) walk(c.clips || c.nested?.clips);
  await Promise.all(jobs);
  return jobs.length;
}

/** A text style with a run's font put in. Axes and extras belong to the layer's own font. */
export const runFont = (s, r) => (r ? { ...s, font: r.font ?? s.font, weight: r.weight ?? s.weight, italic: r.italic ?? s.italic, ...(r.font && r.font !== s.font ? { axes: null } : {}) } : s);
