// The background of a photo removed by Cueito Kiwi (https://cueito.com/docs). Used by the editor
// (routes/studio.js) and by the MCP tool cut_out_photo. It takes credits once the cutout is there,
// and only once: a cutout is kept for a while per user, and the same photo again is free.
import crypto from 'node:crypto';
import { CUTOUT_MAX_BYTES, CUTOUT_CREDITS, CUTOUT_TYPES } from '@framity/shared/studio/photoCutout';
import { prisma } from '../db.js';
import { cueitoKey } from './cueito.js';
import { HttpError, badRequest } from './errors.js';
import { sniff } from './media-probe.js';
import { assertCanProcess } from './plans.js';
import { askCueito, charge, inTurns } from './speech.js';

const KEEP_MS = 60 * 60_000;
const KEEP_BYTES = 64 * 1024 * 1024;
const turn = inTurns(3); // for the whole server
const WORDS = {
  late: 'Removing the background took too long. Please try again in a minute.',
  away: 'Removing backgrounds is not available right now. Please try again later.',
  refused: 'This picture could not be read. Use a JPG, PNG or WebP photo of at most 20 MB and 25 megapixels.',
};

const mimeOf = (file) => {
  try {
    return sniff(file)?.mime;
  } catch { // no file we know: its words are for links, not for photos
    return undefined;
  }
};

const kept = new Map(); // "user:hash" -> { id, userId, at, paid, making | file }

function tidy() {
  let bytes = 0;
  for (const [k, e] of [...kept].reverse()) { // newest first
    if (!e.file) continue;
    bytes += e.file.length;
    if (bytes > KEEP_BYTES || Date.now() - e.at > KEEP_MS) kept.delete(k);
  }
}
setInterval(tidy, 5 * 60_000).unref();

async function make(photo, mime, onStart) {
  return turn(async () => {
    onStart?.();
    const file = await askCueito('/images/background-removal', () => {
      const form = new FormData();
      form.append('file', new Blob([photo], { type: mime }), `photo.${mime.split('/')[1]}`);
      form.append('model', 'kiwi');
      form.append('format', 'webp');
      return { headers: { Authorization: `Bearer ${cueitoKey()}` }, body: form };
    }, { words: WORDS });
    if (mimeOf(file) !== 'image/webp') {
      console.error('cutout: Cueito sent something else than a picture');
      throw new HttpError(503, WORDS.away);
    }
    return file;
  });
}

/**
 * photo: the file as a Buffer. included: part of an AI video, which has its own price, so it takes no
 * credits. Resolves to { id, file: a WebP with transparency, credits: what this call took }.
 */
export async function cutOutPhoto(user, photo, { projectId = null, title = null, included = false, report } = {}) {
  if (!cueitoKey()) {
    console.error('cutout: CUEITO_API_KEY is not set in server/.env');
    throw new HttpError(503, WORDS.away);
  }
  if (!Buffer.isBuffer(photo) || photo.length < 32) throw badRequest('There is no picture');
  const mime = mimeOf(photo);
  if (!CUTOUT_TYPES.includes(mime) || photo.length > CUTOUT_MAX_BYTES) throw badRequest(WORDS.refused);
  tidy();
  const key = `${user.id}:${crypto.createHash('sha256').update(photo).digest('hex')}`;
  let e = kept.get(key);
  if (!e?.paid && !included) {
    const { role } = (await prisma.user.findUnique({ where: { id: user.id }, select: { role: true } })) || {};
    if (role !== 'admin') {
      const { remaining } = await assertCanProcess(user.id);
      const waiting = [...kept.values()].filter((x) => x.userId === user.id && !x.paid && !x.included && x !== e).length;
      if (remaining + 1e-9 < (waiting + 1) * CUTOUT_CREDITS) throw new HttpError(402, `A photo cutout needs ${CUTOUT_CREDITS} credits and you have ${Math.max(0, Math.floor(remaining))} left. Get more credits on the Billing page.`, { code: 'CREDITS' });
    }
    e = kept.get(key); // the same photo may have been sent meanwhile
  }
  if (!e) {
    e = { id: crypto.randomUUID(), userId: user.id, at: Date.now(), paid: false, included };
    kept.set(key, e);
    e.making = make(photo, mime, () => report?.(0.2, 'Removing the background')).then(
      (file) => Object.assign(e, { file, making: null, at: Date.now() }),
      (err) => { kept.delete(key); throw err; },
    );
  }
  if (e.making) await e.making;
  e.at = Date.now();
  if (e.paid) return { id: e.id, file: e.file, credits: 0 };
  e.paid = true; // first, so two calls at once can't both pay
  if (included) return { id: e.id, file: e.file, credits: 0 };
  try {
    await charge(user.id, CUTOUT_CREDITS, { projectId, title, kind: 'cutout' });
  } catch (err) {
    kept.delete(key);
    throw err;
  }
  return { id: e.id, file: e.file, credits: CUTOUT_CREDITS };
}

export const hasCutout = () => !!cueitoKey();

/** The file of a cutout made a moment ago, by its id. */
export const cutoutFile = (userId, id) => [...kept.values()].find((e) => e.id === id && e.userId === userId && e.paid)?.file || null;
