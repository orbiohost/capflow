'use client';

/*
 * Making fonts show up in previews: Google fonts by name (a stylesheet link), uploaded brand
 * fonts from their file in the account (a FontFace). Each is loaded once per page.
 */
const loaded = new Map(); // family -> Promise

/*
 * The whole Google Fonts catalogue, most popular first: [family, category, variants], where
 * category is s(ans) r(serif) d(isplay) h(andwriting) m(ono) and variants is "400,700,400i".
 * Bundled (from fonts.google.com/metadata/fonts) and loaded only when a font list needs it.
 */
let catalog = null; // Promise<{ list, byFamily }>
export function googleFontCatalog() {
  catalog ||= import('./googleFonts.json').then((m) => {
    const list = (m.default || m).map(([family, category, variants]) => ({ family, category, variants: variants ? variants.split(',') : [] }));
    return { list, byFamily: new Map(list.map((f) => [f.family.toLowerCase(), f])) };
  });
  return catalog;
}

/**
 * The css2 stylesheet URL for a family. It names only the styles the family has: Google answers
 * 400 (and no font) when any listed weight or italic is missing, e.g. 700 for Bebas Neue.
 */
export function googleFontUrl(family, variants) {
  const name = encodeURIComponent(family).replace(/%20/g, '+');
  const base = `https://fonts.googleapis.com/css2?family=${name}`;
  if (!variants?.length) return `${base}&display=swap`;
  const styles = variants
    .map((v) => [v.endsWith('i') ? 1 : 0, parseInt(v, 10) || 400])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const italics = styles.some(([i]) => i);
  const spec = italics ? `ital,wght@${styles.map(([i, w]) => `${i},${w}`).join(';')}` : `wght@${styles.map(([, w]) => w).join(';')}`;
  return `${base}:${spec}&display=swap`;
}

function addStylesheet(id, href, fallback) {
  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = href;
  // resolves when the fonts in it are known: before that, asking for one gives nothing
  return new Promise((resolve) => {
    link.onload = () => resolve();
    link.onerror = () => {
      if (!fallback || link.href === fallback || fallback === href) return resolve();
      link.onerror = () => resolve();
      link.href = fallback;
    };
    document.head.appendChild(link);
  });
}

/** Make a Google font usable by name. Only its stylesheet loads; the browser fetches the files it draws. */
export function loadGoogleFont(family) {
  if (!family || typeof document === 'undefined') return Promise.resolve();
  if (loaded.has(family)) return loaded.get(family);
  const id = `gf-${family.replace(/\s+/g, '-')}`;
  const p = document.getElementById(id)
    ? Promise.resolve()
    : googleFontCatalog()
        .catch(() => null)
        .then((c) => {
          if (document.getElementById(id)) return undefined;
          const known = c?.byFamily.get(family.toLowerCase());
          // a family outside the catalogue (newer than it) still gets its default style
          return addStylesheet(id, googleFontUrl(known?.family || family, known?.variants), googleFontUrl(family));
        });
  loaded.set(family, p);
  return p;
}

/** The file of an uploaded brand font, from the account. */
export async function fetchBrandFontFile(asset) {
  const res = await fetch(`${asset.url}?via=app`, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Could not load the font "${asset.name}" (${res.status})`);
  return res.blob();
}

/** Load a brand kit font ({ family, kind, assetId }) so previews can use it. */
export function loadBrandFont(font, assets) {
  if (!font?.family) return Promise.resolve();
  if (font.kind !== 'custom') return loadGoogleFont(font.family);
  if (loaded.has(font.family)) return loaded.get(font.family);
  const asset = assets.find((a) => a.id === font.assetId);
  if (!asset) return Promise.resolve();
  const p = fetchBrandFontFile(asset)
    .then((blob) => blob.arrayBuffer())
    .then((buf) => new FontFace(font.family, buf).load())
    .then((face) => document.fonts.add(face))
    .catch((e) => {
      loaded.delete(font.family);
      console.warn('[brand] font failed', font.family, e);
    });
  loaded.set(font.family, p);
  return p;
}

/** A family name from a font file name: "Acme-Sans_Bold.ttf" -> "Acme Sans Bold" */
export const familyFromFile = (name) => String(name || 'Font').replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim();
