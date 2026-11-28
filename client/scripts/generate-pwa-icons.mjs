// Builds the installed-app icons in public/icons from the CapFlow mark (src/app/icon.svg).
// Run after changing the logo:  node scripts/generate-pwa-icons.mjs
// sharp comes with Next.js, so there is nothing extra to install.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons');

const gradient = `<linearGradient id="bg" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF8A3D"/><stop offset=".55" stop-color="#FF5A4E"/><stop offset="1" stop-color="#FF2F7A"/></linearGradient>`;
const mark = `<rect x="6.5" y="11" width="6.5" height="4" rx="2" fill="#fff" fill-opacity=".92"/><rect x="14.6" y="9.6" width="11" height="6.8" rx="2.4" fill="#FFD148" transform="rotate(-4 20.1 13)"/><rect x="6.5" y="19" width="19" height="4" rx="2" fill="#fff" fill-opacity=".7"/>`;

// "any": the rounded tile, as on the website
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs>${gradient}</defs><rect width="32" height="32" rx="7" fill="url(#bg)"/>${mark}</svg>`;

// full-bleed square; the OS applies its own mask (Android adaptive icons, iOS rounding).
// The mark is shrunk into the central 80% safe zone so no mask clips it.
const fullBleed = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs>${gradient}</defs><rect width="32" height="32" fill="url(#bg)"/><g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${mark}</g></svg>`;

const icons = [
  { file: 'icon-192.png', size: 192, svg: rounded },
  { file: 'icon-512.png', size: 512, svg: rounded },
  { file: 'maskable-192.png', size: 192, svg: fullBleed(0.78) },
  { file: 'maskable-512.png', size: 512, svg: fullBleed(0.78) },
  { file: 'apple-touch-icon.png', size: 180, svg: fullBleed(0.9) },
];

await mkdir(out, { recursive: true });
for (const { file, size, svg } of icons) {
  await sharp(Buffer.from(svg), { density: (size / 32) * 72 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toFile(path.join(out, file));
  console.log(`public/icons/${file}  ${size}x${size}`);
}
