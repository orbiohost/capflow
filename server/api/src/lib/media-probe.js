// What a media file is, read from its bytes (never from its name or what a website calls it), and
// the facts a project's media entry needs: size of the picture, duration, sound.
import fs from 'node:fs/promises';
import { ALL_FORMATS, FilePathSource, Input } from 'mediabunny';
import { measuredFps } from '@framity/shared/studio/frameRate';
import { HttpError } from './errors.js';

const MB = 1024 * 1024;
const MAX_IMAGE_BYTES = 50 * MB;
const MAX_IMAGE_PIXELS = 64e6; // ~256 MB once decoded: more than that crashes a browser tab
const MAX_JSON_BYTES = 10 * MB;
const PROBE_MS = 20_000;

const wrong = (message) => new HttpError(422, message);

const HEIC = ['heic', 'heix', 'hevc', 'heim', 'heis', 'mif1', 'msf1'];

/** { type, ext, mime } from the first bytes of a file. Throws with what to do instead. */
export function sniff(head) {
  const ascii = (a, b) => head.toString('latin1', a, b);
  const is = (...bytes) => bytes.every((b, i) => head[i] === b);
  const as = (type, ext, mime) => ({ type, ext, mime });

  if (is(0x89, 0x50, 0x4e, 0x47)) return as('image', '.png', 'image/png');
  if (is(0xff, 0xd8, 0xff)) return as('image', '.jpg', 'image/jpeg');
  if (ascii(0, 4) === 'GIF8') return as('gif', '.gif', 'image/gif');
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return as('image', '.webp', 'image/webp');
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return as('audio', '.wav', 'audio/wav');
  if (ascii(0, 2) === 'BM' && head.length > 26 && head.readUInt32LE(6) === 0) return as('image', '.bmp', 'image/bmp');
  if (ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'avif' || brand === 'avis') return as('image', '.avif', 'image/avif');
    if (HEIC.includes(brand)) throw wrong('This is a HEIC photo, which browsers can\'t open. Use a JPG, PNG or WebP version.');
    if (/^M4[AB] /.test(brand)) return as('audio', '.m4a', 'audio/mp4');
    if (brand === 'qt  ') return as('video', '.mov', 'video/quicktime');
    return as('video', '.mp4', 'video/mp4');
  }
  if (['moov', 'mdat', 'wide', 'free', 'skip'].includes(ascii(4, 8))) return as('video', '.mov', 'video/quicktime');
  if (is(0x1a, 0x45, 0xdf, 0xa3)) return ascii(0, 64).includes('webm') ? as('video', '.webm', 'video/webm') : as('video', '.mkv', 'video/x-matroska');
  if (ascii(0, 4) === 'OggS') return as('audio', '.ogg', 'audio/ogg');
  if (ascii(0, 4) === 'fLaC') return as('audio', '.flac', 'audio/flac');
  if (ascii(0, 3) === 'ID3') return as('audio', '.mp3', 'audio/mpeg');
  if (head[0] === 0xff && (head[1] & 0xf6) === 0xf0) return as('audio', '.aac', 'audio/aac');
  if (head[0] === 0xff && (head[1] & 0xe0) === 0xe0) return as('audio', '.mp3', 'audio/mpeg');
  if (ascii(0, 4) === 'glTF') return as('model', '.glb', 'model/gltf-binary');

  const text = head.toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (text.startsWith('{')) return as('lottie', '.json', 'application/json');
  if (/^<(\?xml|!--|!doctype svg|svg)/i.test(text) && /<svg[\s>]/i.test(text)) {
    throw wrong('This is an SVG drawing. Read it and pass its code to add_shape (svg): it stays sharp at any size and can be recoloured and animated.');
  }
  if (text.startsWith('<')) throw wrong('That link opens a web page, not a file. Find the direct link to the image, video or sound on that page (it usually ends in .jpg, .png, .mp4 or .mp3).');
  throw wrong('This is not a file the editor can use. It takes video (MP4, MOV, WebM, MKV), audio (MP3, WAV, M4A, AAC, OGG, FLAC), images (JPG, PNG, WebP, AVIF, BMP), GIF, Lottie (.json) and 3D models (.glb).');
}

function jpegSize(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const marker = b[i + 1];
    if (marker === 0xff) {
      i += 1; // padding
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function webpSize(b) {
  const kind = b.toString('latin1', 12, 16);
  if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  if (kind === 'VP8L') {
    const n = b.readUInt32LE(21);
    return { width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1 };
  }
  return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
}

/** The biggest picture inside (an AVIF also lists its tiles and its transparency). */
function avifSize(b) {
  let best = null;
  const end = Math.min(b.length, MB);
  for (let i = b.indexOf('ispe'); i > 0 && i + 16 <= end; i = b.indexOf('ispe', i + 4)) {
    const size = { width: b.readUInt32BE(i + 8), height: b.readUInt32BE(i + 12) };
    if (!best || size.width * size.height > best.width * best.height) best = size;
  }
  return best;
}

/** Seconds one round of a GIF takes, with the browsers' rule that a delay under 20 ms means 100 ms. */
function gifDuration(b) {
  const table = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  let i = 13 + table(b[10]);
  let total = 0;
  const skipBlocks = () => {
    while (i < b.length && b[i]) i += b[i] + 1;
    i += 1;
  };
  while (i < b.length && b[i] !== 0x3b) {
    if (b[i] === 0x21) {
      if (b[i + 1] === 0xf9 && i + 6 < b.length) {
        const delay = b.readUInt16LE(i + 4);
        total += delay < 2 ? 10 : delay;
      }
      i += 2;
    } else if (b[i] === 0x2c) i += 11 + table(b[i + 9]);
    else break;
    skipBlocks();
  }
  return total / 100 || 3;
}

async function imageFacts(path, size, kind) {
  if (size > MAX_IMAGE_BYTES) throw wrong('This image is over 50 MB. Use a smaller version.');
  const b = await fs.readFile(path);
  const dims = {
    '.png': () => ({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) }),
    '.gif': () => ({ width: b.readUInt16LE(6), height: b.readUInt16LE(8) }),
    '.bmp': () => ({ width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) }),
    '.jpg': () => jpegSize(b),
    '.webp': () => webpSize(b),
    '.avif': () => avifSize(b),
  }[kind.ext]();
  if (!dims?.width || !dims?.height) throw new Error('no picture size');
  if (dims.width * dims.height > MAX_IMAGE_PIXELS) throw wrong(`This image is ${dims.width} × ${dims.height}, too big to edit with. Use a version of about 4000 px or less.`);
  return { ...kind, ...dims, duration: kind.type === 'gif' ? gifDuration(b) : 5, hasAudio: false };
}

async function lottieFacts(path, size, kind) {
  if (size > MAX_JSON_BYTES) throw wrong('This Lottie file is over 10 MB');
  let json = null;
  try {
    json = JSON.parse((await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  } catch {}
  if (!Array.isArray(json?.layers) || !(Number(json.op) > 0)) throw wrong('This is data, not a Lottie animation. The editor takes Lottie .json files.');
  const fr = Number(json.fr) || 30;
  return { ...kind, width: Number(json.w) || 512, height: Number(json.h) || 512, duration: Math.max(0.1, (Number(json.op) - (Number(json.ip) || 0)) / fr), hasAudio: false };
}

async function avFacts(path, kind) {
  const input = new Input({ source: new FilePathSource(path), formats: ALL_FORMATS });
  let timer;
  try {
    const read = async () => {
      const [video, audio] = [await input.getPrimaryVideoTrack(), await input.getPrimaryAudioTrack()];
      if (!video && !audio) throw new Error('no tracks');
      const duration = await input.computeDuration();
      if (!(duration > 0)) throw new Error('no duration');
      // an MP3 with a cover picture, an MP4 with sound only
      if (!video || kind.type === 'audio') {
        const mime = kind.type === 'audio' ? kind.mime : kind.ext === '.webm' ? 'audio/webm' : 'audio/mp4';
        const ext = kind.type === 'audio' ? kind.ext : kind.ext === '.webm' ? '.weba' : '.m4a';
        return { type: 'audio', ext, mime, duration, hasAudio: true };
      }
      const stats = await video.computePacketStats(60).catch(() => null);
      return { ...kind, width: video.displayWidth, height: video.displayHeight, duration, hasAudio: !!audio, fps: measuredFps(stats?.averagePacketRate) };
    };
    return await Promise.race([read(), new Promise((_, reject) => (timer = setTimeout(() => reject(new Error('timed out')), PROBE_MS)))]);
  } finally {
    clearTimeout(timer);
    input.dispose?.();
  }
}

/** { type, ext, mime, size, duration, width?, height?, hasAudio, fps? } of a file on disk. */
export async function probeMedia(path) {
  const { size } = await fs.stat(path);
  if (!size) throw wrong('The file is empty');
  const handle = await fs.open(path);
  let head;
  try {
    const buffer = Buffer.alloc(Math.min(size, 4096));
    await handle.read(buffer, 0, buffer.length, 0);
    head = buffer;
  } finally {
    await handle.close();
  }
  const kind = sniff(head);
  try {
    if (kind.type === 'model') return { ...kind, size, width: 1024, height: 1024, duration: 10, hasAudio: false };
    if (kind.type === 'lottie') return { ...(await lottieFacts(path, size, kind)), size };
    if (kind.type === 'image' || kind.type === 'gif') return { ...(await imageFacts(path, size, kind)), size };
    return { ...(await avFacts(path, kind)), size };
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw wrong(`This ${kind.type} file could not be read. It may be damaged or cut off: use another one.`);
  }
}
