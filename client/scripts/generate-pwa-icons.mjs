// Builds every version of the Framity logo from the one original, public/logo/framity-original.svg:
// the logo files the pages use, the browser tab's icon, the installed app's icons, the Android and
// Windows icons, the start pictures, and the outlines the invoice and the watermark draw.
// Run after changing the original:  node scripts/generate-pwa-icons.mjs
// sharp comes with Next.js, so there is nothing extra to install.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(root, '..');
const at = (...p) => path.join(root, ...p);
const save = async (file, data) => {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, data);
  console.log(path.relative(repo, file).replaceAll('\\', '/'));
};

const original = await readFile(at('public/logo/framity-original.svg'), 'utf8');
const mark = /class="cls-1" d="([^"]+)"/.exec(original)[1];
const word = [...original.matchAll(/class="cls-2" d="([^"]+)"/g)].map((m) => m[1]).join('');
const MARK_W = 15.6, MARK_H = 11.5; // the F alone, its long stroke included

/** An outline made k times as large, then moved. Knows the commands the original uses (no arcs). */
function place(d, k, dx, dy) {
  const n = (v) => String(Math.round(v * 1000) / 1000);
  return d.replace(/([a-z])([^a-z]*)/gi, (_, c, rest) => {
    if (/a/i.test(c)) throw new Error('place() does not know arcs');
    const own = c === c.toUpperCase(); // capitals are places, small letters are steps
    return c + (rest.match(/-?(?:\d+\.?\d*|\.\d+)/g) || []).map((v, i) => n(v * k + (own ? (c === 'V' || (c !== 'H' && i % 2) ? dy : dx) : 0))).join(' ');
  });
}
// Next to the word the F is smaller than in the original, where its stroke ran over the first letter:
// two thirds of the size, ending just before the word, the middles of both at one height.
const SMALLER = 0.66, GAP = 0.3, WORD = { x: 10.28, w: 22.96, middle: 7.75 };
const W = Math.round((MARK_W * SMALLER + GAP + WORD.w) * 100) / 100, H = Math.round(MARK_H * SMALLER * 100) / 100; // the whole logo
const smallMark = place(mark, SMALLER, 0, 0);
const movedWord = place(word, 1, MARK_W * SMALLER + GAP - WORD.x, H / 2 - WORD.middle);

const flow = (w) => `<linearGradient id="f" x1="0" y1="0" x2="${w}" y2="0" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#ff3970"/><stop offset="1" stop-color="#ffd148"/></linearGradient>`;
const tileColour = '<linearGradient id="t" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ff3970"/><stop offset="1" stop-color="#ff9a4d"/></linearGradient>';
const svg = (box, body, size = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"${size}>${body}</svg>`;

const logo = (ink) => svg(`0 0 ${W} ${H}`, `<defs>${flow(MARK_W * SMALLER)}</defs><path fill="url(#f)" d="${smallMark}"/><path fill="${ink}" d="${movedWord}"/>`, ` width="${W * 10}" height="${H * 10}"`);
const markOnly = svg(`0 0 ${MARK_W} ${MARK_H}`, `<defs>${flow(MARK_W)}</defs><path fill="url(#f)" d="${mark}"/>`, ` width="${MARK_W * 10}" height="${MARK_H * 10}"`);

// The icon: a white F on a tile. The brush stroke is thin, so small icons get a thicker one.
// radius 0: a full square, the system cuts its own shape out of it.
const icon = ({ radius = 7.5, scale = 1.62, thick = 0.12 } = {}) => svg('0 0 32 32',
  `<defs>${tileColour}</defs><rect width="32" height="32" rx="${radius}" fill="url(#t)"/><g transform="translate(16 16) scale(${scale}) translate(-7.6 -5.75)"><path fill="#fff" stroke="#fff" stroke-width="${thick}" stroke-linejoin="round" d="${mark}"/></g>`);
const forSize = (px) => (px <= 32 ? { scale: 1.85, thick: 0.75 } : px <= 64 ? { scale: 1.74, thick: 0.42 } : {});
const png = (source, w, h = w) => sharp(Buffer.from(source), { density: Math.min(2400, Math.max(72, (w / 32) * 72)) }).resize(w, h).png({ compressionLevel: 9 }).toBuffer();
const iconPng = (px, options) => png(icon({ ...forSize(px), ...options }), px);

/** A .ico of PNG pictures. */
async function ico(sizes) {
  const pictures = await Promise.all(sizes.map((s) => iconPng(s)));
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  sizes.forEach((s, i) => {
    const p = 6 + 16 * i;
    head.writeUInt8(s % 256, p);
    head.writeUInt8(s % 256, p + 1);
    head.writeUInt16LE(1, p + 4);
    head.writeUInt16LE(32, p + 6);
    head.writeUInt32LE(pictures[i].length, p + 8);
    head.writeUInt32LE(offset, p + 12);
    offset += pictures[i].length;
  });
  return Buffer.concat([head, ...pictures]);
}

// ---- the website ---
await save(at('public/logo/framity.svg'), logo('#fdfdfd'));
await save(at('public/logo/framity-dark.svg'), logo('#17120f'));
await save(at('public/logo/framity-mark.svg'), markOnly);
await save(at('src/app/icon.svg'), icon({ scale: 1.8, thick: 0.6 })); // (a browser tab: always small)
await save(at('src/app/favicon.ico'), await ico([16, 32, 48]));
for (const size of [192, 512]) {
  await save(at(`public/icons/icon-${size}.png`), await iconPng(size));
  await save(at(`public/icons/maskable-${size}.png`), await iconPng(size, { radius: 0, scale: 1.3 }));
}
await save(at('public/icons/apple-touch-icon.png'), await iconPng(180, { radius: 0, scale: 1.6 }));
// drawn by the invoice (server) and the watermark of free exports (Studio)
await save(path.join(repo, 'server/shared/src/brand.js'), `// Made by client/scripts/generate-pwa-icons.mjs from client/public/logo/framity-original.svg: don't edit.
/** The logo's outlines, as SVG path data in a box of width x height. */
export const LOGO = {
  width: ${W},
  height: ${H},
  from: '#ff3970', // the F's colours, left to right over markWidth
  to: '#ffd148',
  markWidth: ${Math.round(MARK_W * SMALLER * 100) / 100},
  mark: '${smallMark}',
  word: '${movedWord}',
};
`);

// ---- the Windows app ---
const desktop = path.join(repo, 'apps/desktop/src-tauri/icons');
if (existsSync(desktop)) {
  for (const [file, size] of [['32x32.png', 32], ['128x128.png', 128], ['128x128@2x.png', 256], ['icon.png', 512]]) await save(path.join(desktop, file), await iconPng(size));
  await save(path.join(desktop, 'icon.ico'), await ico([16, 24, 32, 48, 64, 256]));
}

// ---- the Android app ---
const res = path.join(repo, 'apps/mobile/android/app/src/main/res');
if (existsSync(res)) {
  for (const [name, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
    const dir = path.join(res, `mipmap-${name}`), px = 48 * k;
    await save(path.join(dir, 'ic_launcher.png'), await iconPng(px, { scale: 1.6, thick: 0.35 }));
    await save(path.join(dir, 'ic_launcher_round.png'), await iconPng(px, { radius: 16, scale: 1.4, thick: 0.35 }));
    // 108 dp, of which the system shows the middle 66 to 72
    await save(path.join(dir, 'ic_launcher_foreground.png'), await iconPng(108 * k, { radius: 0, scale: 1.02, thick: 0.25 }));
  }
  for (const folder of (await readdir(res)).filter((f) => /^drawable(-(land|port)-\w+)?$/.test(f))) {
    const file = path.join(res, folder, 'splash.png');
    if (!existsSync(file)) continue;
    const { width, height } = await sharp(file).metadata(), w = Math.round(Math.min(width, height) * 0.52);
    const picture = await sharp(Buffer.from(logo('#fdfdfd')), { density: 300 }).resize({ width: w }).png().toBuffer();
    await save(file, await sharp({ create: { width, height, channels: 3, background: '#0b0908' } }).composite([{ input: picture }]).png({ compressionLevel: 9 }).toBuffer());
  }
}
// their own start pages have no network: the mark is written into them
for (const file of ['apps/desktop/shell/index.html', 'apps/mobile/www/offline.html'].map((f) => path.join(repo, f)).filter(existsSync)) {
  const html = await readFile(file, 'utf8');
  await save(file, html.replace(/<div class="logo">[\s\S]*?<\/div>/, `<div class="logo">${logo('#fdfdfd')}</div>`));
}
