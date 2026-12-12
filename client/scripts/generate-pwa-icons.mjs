// Builds the installed-app icons in public/icons from the Framity mark (src/app/icon.svg).
// Run after changing the logo:  node scripts/generate-pwa-icons.mjs
// sharp comes with Next.js, so there is nothing extra to install.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'public', 'icons');

const gradient = `<linearGradient id="bg" x1="8" y1="8" x2="25" y2="25" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FF8A3D"/><stop offset=".55" stop-color="#FF5A4E"/><stop offset="1" stop-color="#FF2F7A"/></linearGradient>`;
const mark = `<path d="M10.5 23.5V9.5H22" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><rect x="13" y="14.6" width="8.2" height="3.8" rx="1.9" fill="#FFD148" transform="rotate(-6 17.1 16.5)"/><path d="M23.5 19.5V23.5H19.5" fill="none" stroke="url(#bg)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>`;

// "any": the mark on a rounded tile of the app's dark background (an installed icon needs a solid square)
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs>${gradient}</defs><rect width="32" height="32" rx="7" fill="#0B0B10"/>${mark}</svg>`;

// full-bleed square; the OS applies its own mask (Android adaptive icons, iOS rounding).
// The mark is shrunk into the central 80% safe zone so no mask clips it.
const fullBleed = (scale) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><defs>${gradient}</defs><rect width="32" height="32" fill="#0B0B10"/><g transform="translate(16 16) scale(${scale}) translate(-16 -16)">${mark}</g></svg>`;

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
