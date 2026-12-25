// A product's page on a shop's website: name, price, a line of text and photos, from what the page
// itself says for search engines (schema.org data, Open Graph tags). Only public https addresses
// (safe-fetch.js). Many big marketplaces refuse this; then the user adds photos by hand.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { badRequest, HttpError } from '../errors.js';
import { checkUrl, downloadTo } from '../safe-fetch.js';

const MB = 1024 * 1024;
const NO_LUCK = 'This page doesn\'t let us read the product. Add its photos and type the name and price instead.';

const plain = (v, max = 200) => String(v ?? '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim().slice(0, max);
const money = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.,]/g, '').replace(/,(?=\d{2,3}(\D|$))/g, ''));
  return Number.isFinite(n) && n > 0 && n < 1e9 ? n : 0;
};
const SIGNS = { INR: '₹', USD: '$', EUR: '€', GBP: '£', AED: 'AED ', AUD: 'A$', CAD: 'C$' };

const attr = (tag, name) => new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag)?.slice(1).find((x) => x !== undefined) || '';

/** Everything in the page's JSON-LD, flat. */
function dataOf(html) {
  const out = [];
  const walk = (v) => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (!v || typeof v !== 'object') return;
    out.push(v);
    if (v['@graph']) walk(v['@graph']);
    if (v.mainEntity) walk(v.mainEntity);
    if (v.hasVariant) walk(v.hasVariant);
  };
  for (const [, json] of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      walk(JSON.parse(json.trim()));
    } catch { /* a broken block: the next one may be fine */ }
  }
  return out;
}

/** What a page says about its product. Pure, for the tests. */
export function readProduct(html, address) {
  const metas = new Map();
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (attr(tag, 'property') || attr(tag, 'name') || attr(tag, 'itemprop')).toLowerCase();
    if (key && !metas.has(key)) metas.set(key, attr(tag, 'content'));
  }
  const isProduct = (d) => [d['@type']].flat().some((t) => /^Product(Group)?$/i.test(t));
  const product = dataOf(html).find((d) => isProduct(d) && (d.offers || d.image)) || {};
  const offers = [product.offers].flat().filter(Boolean).flatMap((o) => (o.offers ? [o, ...[o.offers].flat()] : [o]));
  const offer = offers.find((o) => money(o.price ?? o.lowPrice)) || {};
  const price = money(offer.price ?? offer.lowPrice) || money(metas.get('product:sale_price:amount')) || money(metas.get('product:price:amount')) || money(metas.get('og:price:amount'));
  const specs = [offer.priceSpecification].flat().filter(Boolean);
  const listed = Math.max(0, ...specs.filter((s) => /list|strike|mrp|regular/i.test(String(s.priceType || s.name || ''))).map((s) => money(s.price)), money(metas.get('product:original_price:amount')), money(metas.get('product:price:amount')));
  const code = String(offer.priceCurrency || metas.get('product:price:currency') || metas.get('og:price:currency') || 'INR').toUpperCase();
  const pictures = [product.image].flat().map((i) => (typeof i === 'string' ? i : i?.url || i?.contentUrl)).concat(metas.get('og:image:secure_url'), metas.get('og:image'));
  const images = [];
  for (const p of pictures) {
    if (!p) continue;
    try {
      const url = checkUrl(plain(p, 2000), address).href;
      if (!images.includes(url)) images.push(url);
    } catch { /* not a picture we may open */ }
  }
  return {
    name: plain(product.name || metas.get('og:title') || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1], 120),
    text: plain(product.description || metas.get('og:description') || metas.get('description'), 400),
    brand: plain(typeof product.brand === 'string' ? product.brand : product.brand?.name || metas.get('og:site_name'), 80),
    price, was: listed > price ? listed : 0, currency: SIGNS[code] || '₹', images: images.slice(0, 6),
  };
}

/** Read the page and fetch its photos into `folder`: { product, files: [path] }. */
export async function fetchProduct(address, folder) {
  const url = checkUrl(address).href;
  const page = path.join(folder, 'page.html');
  try {
    await downloadTo(url, page, { maxBytes: 6 * MB, tooBig: NO_LUCK, signal: AbortSignal.timeout(25_000) });
  } catch (err) {
    if (err instanceof HttpError && err.status !== 400) throw new HttpError(422, NO_LUCK);
    throw err;
  }
  const product = readProduct(await readFile(page, 'utf8'), url);
  if (!product.name || (!product.images.length && !product.price)) throw new HttpError(422, NO_LUCK);
  const files = [];
  for (const [i, image] of product.images.slice(0, 5).entries()) {
    const file = path.join(folder, `photo-${i}`);
    await downloadTo(image, file, { maxBytes: 15 * MB, tooBig: 'too big', signal: AbortSignal.timeout(20_000) }).then(() => files.push(file), () => {});
  }
  return { product: { ...product, url }, files };
}

export const cleanLink = (v) => {
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (s.length > 2000) throw badRequest('That link is too long');
  return checkUrl(/^https?:\/\//i.test(s) ? s.replace(/^http:/i, 'https:') : `https://${s}`).href;
};
