// Takes the app screens of the landing page from the real editor. See README.md
//   node screens.mjs build [names]    makes the demo projects (once), keeps their ids in <work>/ids.json
//   node screens.mjs shots [names]    pictures  -> client/public/landing/*.webp
//   node screens.mjs ai <plan> <result>   the AI Editor: ids of a video that waits for its OK and of a finished one
//   node screens.mjs loops [names]    short silent videos -> client/public/landing/*.mp4 and their first picture
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { AT, build } from './project.mjs';

const env = (name, or) => process.env[name] || or;
const WEB = env('WEB', 'http://localhost:3100'), API = env('API', 'http://localhost:4100'), TOKEN = env('TOKEN'), SESSION = env('SESSION', 'x');
const WORK = env('WORK'), CLIPS = env('CLIPS'), CHROME = env('CHROME', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
if (!WORK) throw new Error('Set WORK to an empty folder (with puppeteer-core installed in it). See README.md');
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public/landing');
const puppeteer = (await import(pathToFileURL(createRequire(`${WORK}/x.js`).resolve('puppeteer-core')))).default;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ffmpeg = (...args) => { const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: 'inherit' }); if (r.status) throw new Error('ffmpeg failed'); };
fs.mkdirSync(OUT, { recursive: true });

let browser;
process.on('uncaughtException', async (e) => { console.error(e); await browser?.close(); process.exit(1); });
const [job, only] = process.argv.slice(2);
const wanted = (name) => !only || only.split(',').includes(name);
browser = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: `${WORK}/${env('PROFILE', 'profile')}`, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

async function open(url, { width = 1200, height = 750, scale = 2, phone = false } = {}) {
  // each screen has its own session: the workspace of one must not change another
  const session = await browser.createBrowserContext();
  await session.setCookie({ name: 'capflow_session', value: SESSION, domain: new URL(WEB).hostname, path: '/' });
  const page = await session.newPage();
  // a tab behind another one draws nothing: tell each it is the one in front
  await (await page.createCDPSession()).send('Emulation.setFocusEmulationEnabled', { enabled: true });
  await page.setViewport({ width, height, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone });
  await page.goto(WEB + url, { timeout: 90_000, waitUntil: 'domcontentloaded' });
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return page;
}
async function studio(id, how) {
  const page = await open(`/studio/${id}`, how);
  await page.waitForFunction(() => window.__studio?.getState().doc, { timeout: 60_000, polling: 200 });
  await wait(9000); // fonts, first frames, pictures on the timeline
  await press(page, 'Skip tour');
  return page;
}
const press = (page, text) => page.evaluate((t) => { const b = [...document.querySelectorAll('button,[role=tab]')].find((x) => x.offsetParent && (x.textContent.trim() === t || x.getAttribute('aria-label') === t)); b?.click(); return !!b; }, text);
const seek = (page, t) => page.evaluate((x) => window.__studio.getState().setTime(x), t);
const pick = (page, text) => page.evaluate((t) => { const s = window.__studio.getState(); const c = Object.values(s.doc.clips).find((x) => JSON.stringify(x).includes(t)); if (c) s.select([c.id]); return !!c; }, text);

/** Puts words with their times on a clip, five to a line. */
const caption = async (page, clipId, words) => {
  await page.evaluate((id, list) => {
    const S = window.__studio.getState();
    const mediaId = Object.values(S.doc.clips).find((c) => c.id === id).mediaId;
    const segments = [];
    for (let i = 0; i < list.length; i += 5) {
      const w = list.slice(i, i + 5).map((x, k) => ({ id: `w${i + k}`, word: x.text, start: x.start, end: x.end }));
      segments.push({ id: `s${i}`, start: w[0].start, end: w.at(-1).end, text: w.map((x) => x.text).join(' '), words: w });
    }
    S.commit((d) => { d.captions = { ...d.captions, enabled: true, mediaId, language: 'en', segments }; });
  }, clipId, words);
  await wait(4000); // saved to the server
};

// Whole screens. layout: the workspace; panel: a panel to show (its id, as in the Window menu); tab: a tab to press after that
const SHOTS = {
  studio: { of: 'wide', at: 2.7, select: 'ARE CALLING', layout: 'Essentials', panel: 'transitions' },
  captions: { of: 'reel', at: 4.35, layout: 'Vertical Captions' },
  motion: { of: 'motion', at: 4.7, select: 'Number counter', layout: 'Essentials', panel: 'motion' },
  reel: { of: 'reel', at: 1.4, layout: 'Vertical Video', select: 'Sunrise', panel: 'transitions' },
  phone: { of: 'reel', at: 4.35, how: { width: 390, height: 800, phone: true } },
  // one panel, large: from the layout for small windows, where a panel has the full height
  'panel-sound': { of: 'wide', at: 6.6, tab: 'Sound', text: 'By noon the lake was ours.', only: '.st-drawer.left', how: { width: 1000, height: 960, scale: 3 } },
  'panel-captions': { of: 'reel', at: 4.35, tab: 'Captions', only: '.st-drawer.left', how: { width: 1000, height: 800, scale: 3 } },
  // for the feature pages
  effects: { of: 'cuts', at: 1.62, layout: 'Essentials', panel: 'transitions', select: 'Boat on' },
  colour: { of: 'wide', at: 6.6, layout: 'Colour', select: 'Boat on' },
  sound: { of: 'wide', at: 6.6, layout: 'Essentials', panel: 'sound', text: 'By noon the lake was ours.', select: 'By noon' },
  'panel-motion': { of: 'motion', at: 4.7, tab: 'Motion', only: '.st-drawer.left', how: { width: 1000, height: 900, scale: 3 } },
  'panel-effects': { of: 'cuts', at: 1.62, tab: 'Transitions', only: '.st-drawer.left', how: { width: 1000, height: 900, scale: 3 } },
  converter: { files: ['sunrise', 'lake'], how: { width: 1200, height: 750 } },
  'converter-phone': { files: ['sunrise', 'lake'], how: { width: 390, height: 640, phone: true } },
  // tiles of the features page: the same moment before and after
  ...Object.fromEntries(['plain', 'graded', 'before', 'after'].map((n) => [`tile-${n}`, { of: 'tiles', at: AT[n] + 0.8, layout: 'Focus', only: 'video', to: 960, how: { width: 1280, height: 1000 } }])),
  // only the video
  'motion-video': { of: 'motion', at: 4.7, layout: 'Focus', only: 'video', how: { width: 1280, height: 1000 } },
};
// Short silent videos, from a to b seconds
const LOOPS = {
  editing: { of: 'wide', from: 3.2, to: 8.2, fps: 15, layout: 'Essentials', panel: 'transitions', crf: 27 },
  cuts: { of: 'cuts', from: 0.9, to: 6.9, fps: 20, layout: 'Focus', only: 'video', how: { width: 1280, height: 1000, scale: 1 }, crf: 30 },
  // the finished reel in the phone at the top of the home page
  'hero-reel': { of: 'reel', from: 0.3, to: 7.1, fps: 20, layout: 'Focus', only: 'video', to_width: 480, crf: 29, still: 3, how: { width: 1000, height: 1100, scale: 1 } },
  // tiles of the features page
  ...Object.fromEntries([['keyframes', 0, 3.9], ['graphics', 0, 3.9], ['social', 0, 3.9], ['charts', 0, 3.9], ['map', 0, 4.3], ['effects', 0, 4.8], ['looks', 0, 4.8]].map(([n, a, b]) => [
    `tile-${n}`, { of: 'tiles', from: AT[n] + a, to: AT[n] + b, fps: 20, still: 2, layout: 'Focus', only: 'video', to_width: 720, crf: n === 'map' ? 33 : 30, how: { width: 1280, height: 1000, scale: 1 } },
  ])),
  'tile-timeline': { of: 'wide', from: 3.2, to: 7.2, fps: 15, layout: 'Essentials', only: 'timeline', to_width: 960, crf: 28, how: { width: 1200, height: 750, scale: 1 } },
};

const biggest = (page) => page.evaluateHandle(() => [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]);
/** Waits until the picture is really there: a clip that is still opening shows black. */
const drawn = (page) => page.waitForFunction(() => {
  const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
  const x = Object.assign(document.createElement('canvas'), { width: 24, height: 24 }).getContext('2d');
  x.drawImage(c, 0, 0, 24, 24);
  const d = x.getImageData(0, 0, 24, 24).data;
  let lit = 0;
  for (let i = 0; i < d.length; i += 4) lit += d[i] + d[i + 1] + d[i + 2] > 40;
  return lit > 300;
}, { timeout: 25_000, polling: 400 }).catch(() => console.warn('the picture stayed dark'));

/** The media converter, with two of the clips turned into MP4s for WhatsApp. */
async function converter(s) {
  const page = await open('/tools/converter', s.how);
  await page.waitForFunction(() => document.body.innerText.includes('Drop files here'), { polling: 200 });
  await wait(1500);
  const [picker] = await Promise.all([
    page.waitForFileChooser(),
    page.evaluate(() => [...document.querySelectorAll('button')].find((x) => x.textContent.includes('Drop files here')).click()),
  ]);
  await picker.accept(s.files.map((n) => `${CLIPS}/${n}.mp4`));
  await wait(2500);
  await page.evaluate(() => window.__converter.change('video', { format: 'mp4', codec: 'avc', quality: 'size', targetMb: 16 }));
  await wait(2500);
  return { page, part: page };
}

async function setUp(ids, s, at) {
  if (s.files) return converter(s);
  const page = await studio(ids[s.of], s.how);
  if (s.layout) {
    // (a menu item has its name and a line about it; a tab only the name)
    await press(page, 'Editing');
    await wait(500);
    await page.evaluate((name) => [...document.querySelectorAll('button,[role^=menuitem],[role=option]')].find((b) => b.offsetParent && b.textContent.trim().startsWith(name) && b.textContent.trim().length > name.length)?.click(), s.layout);
    await wait(1200);
  }
  await seek(page, at);
  if (s.select) await pick(page, s.select);
  if (s.panel) await page.evaluate((p) => window.__studio.getState().showPanel(p), s.panel);
  if (s.tab) await press(page, s.tab);
  await wait(1200);
  if (s.text) {
    const box = await page.$('textarea[placeholder^="Type or paste"]');
    await box?.click();
    await page.keyboard.type(s.text);
    await page.evaluate(() => document.activeElement.blur());
  }
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Use Vertical Video')?.nextElementSibling?.click());
  await drawn(page);
  await wait(2000);
  console.log('ready', s.of, s.layout || s.tab || '');
  return { page, part: s.only === 'video' ? await biggest(page) : s.only === 'timeline' ? await page.$('.dk-group[data-panel="timeline"]') : s.only ? await page.$(s.only) : page };
}

const sizes = {};
/** The pictures the page uses: AVIF and WebP, and a half-size AVIF for smaller screens. */
async function save(png, name, to) {
  if (to) png = await sharp(png).resize(to).png().toBuffer();
  const { width, height } = await sharp(png).metadata();
  sizes[name] = [width, height];
  await Promise.all([
    sharp(png).avif({ quality: 58, effort: 5 }).toFile(`${OUT}/${name}.avif`),
    sharp(png).resize(Math.round(width / 2)).avif({ quality: 60, effort: 5 }).toFile(`${OUT}/${name}-s.avif`),
    sharp(png).webp({ quality: 80 }).toFile(`${OUT}/${name}.webp`),
  ]);
}

async function shot(ids, name) {
  const { page, part } = await setUp(ids, SHOTS[name], SHOTS[name].at);
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' }); // again: the first one can go when the page starts
  await part.screenshot({ path: `${WORK}/${name}.png` });
  await page.browserContext().close();
  await save(`${WORK}/${name}.png`, name, SHOTS[name].to);
}

async function loop(ids, name) {
  const s = LOOPS[name], dir = `${WORK}/${name}-frames`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const { page, part } = await setUp(ids, { ...s, how: { scale: 1, ...s.how } }, s.from);
  const count = Math.round((s.to - s.from) * s.fps);
  for (let i = 0; i < count; i++) {
    await seek(page, s.from + i / s.fps);
    await wait(170); // the frame of the clip is decoded and drawn
    await part.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png` });
  }
  await page.browserContext().close();
  await save(`${dir}/${String(Math.round((s.still ?? 0) * s.fps)).padStart(4, '0')}.png`, name, s.to_width);
  ffmpeg('-framerate', String(s.fps), '-i', `${dir}/%04d.png`, '-vf', `${s.to_width ? `scale=${s.to_width}:-2:flags=lanczos,` : ''}crop=trunc(iw/2)*2:trunc(ih/2)*2`, '-c:v', 'libx264', '-preset', 'veryslow', '-crf', String(s.crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', `${OUT}/${name}.mp4`);
}
/** A few at a time: every editor opens its own video decoders. */
async function some(list, n, fn) {
  const todo = [...list];
  await Promise.all(Array.from({ length: n }, async () => { while (todo.length) await fn(todo.shift()); }));
}

if (job === 'build') {
  const old = only && fs.existsSync(`${WORK}/ids.json`) ? JSON.parse(fs.readFileSync(`${WORK}/ids.json`)) : {};
  const ids = { ...old, ...await build({ api: API, token: TOKEN, folder: CLIPS, open: async (id, said) => { const page = await studio(id, { scale: 1 }); if (said) await caption(page, ...said); } }, only?.split(',')) };
  fs.writeFileSync(`${WORK}/ids.json`, JSON.stringify(ids));
  console.log(ids);
}
/** The AI Editor's page without the menu around it. */
async function aiShot(name, edit, view) {
  const page = await open(`/ai-editor?v=${edit}`, view);
  await page.waitForSelector('.aie-scene, .aie-video', { timeout: 60_000 });
  await wait(4000);
  // the finished video: a product on screen, not the first frame
  await page.evaluate(async () => { const v = document.querySelector('video'); if (v) await new Promise((r) => { v.onseeked = r; v.currentTime = 5; setTimeout(r, 5000); }); });
  await wait(800);
  await page.screenshot({ path: `${WORK}/${name}.png` });
  await page.browserContext().close();
  await save(`${WORK}/${name}.png`, name);
}
if (job === 'ai') {
  await some([['ai-editor', only], ['ai-editor-phone', only, { width: 390, height: 800, phone: true }], ['ai-result', process.argv[4]]], 2, (x) => aiShot(...x));
}
const ids = job === 'build' || job === 'ai' ? null : JSON.parse(fs.readFileSync(`${WORK}/ids.json`));
if (job === 'shots') await some(Object.keys(SHOTS).filter(wanted), 4, (name) => shot(ids, name));
if (job === 'loops') await some(Object.keys(LOOPS).filter(wanted), 2, (name) => loop(ids, name));
if (Object.keys(sizes).length) {
  const file = path.resolve(OUT, '../../src/features/landing/screens.json');
  const all = { ...JSON.parse(fs.readFileSync(file)), ...sizes };
  fs.writeFileSync(file, `{\n${Object.keys(all).sort().map((k) => `  "${k}": [${all[k].join(', ')}]`).join(',\n')}\n}\n`);
}
await browser.close();
