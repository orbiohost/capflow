// Sounds an editor makes for an AI assistant on their way to this server. Each one is expected under
// a random id that works once, for one user and one project, and only while the call that asked for it
// is waiting.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { HttpError, badRequest, notFound } from '../errors.js';
import { limitBytes } from '../safe-fetch.js';

const MAX_BYTES = 40 * 1024 * 1024; // 180 s of 16-bit stereo at 48 kHz is 35 MB
const expected = new Map(); // id -> { userId, projectId, file, state: 'open' | 'busy' | 'here' }

/** Wait for `count` sounds, kept in `folder`. { ids, file(id): where it is, once it is here, end() } */
export function expectSounds(userId, projectId, count, folder) {
  const ids = Array.from({ length: count }, () => crypto.randomUUID());
  ids.forEach((id, i) => expected.set(id, { userId, projectId, file: path.join(folder, `sound-${i}.wav`), state: 'open' }));
  return {
    ids,
    file(id) {
      const s = expected.get(id);
      if (s?.state !== 'here') throw new HttpError(502, 'The sound did not arrive from the editor. Try again.');
      return s.file;
    },
    end: () => ids.forEach((id) => expected.delete(id)),
  };
}

/** PUT .../agent/sounds/:soundId with the WAV file as the body. */
export async function receiveSound(userId, projectId, id, req) {
  const s = expected.get(String(id));
  if (!s || s.userId !== userId || s.projectId !== projectId) throw notFound('No such sound');
  if (s.state !== 'open') throw new HttpError(409, 'This sound is already here');
  s.state = 'busy';
  try {
    await pipeline(req, limitBytes(MAX_BYTES, 'The sound is too long'), fs.createWriteStream(s.file));
    const handle = await fs.promises.open(s.file);
    const head = Buffer.alloc(12);
    await handle.read(head, 0, 12, 0).finally(() => handle.close());
    if (head.toString('latin1', 0, 4) !== 'RIFF' || head.toString('latin1', 8, 12) !== 'WAVE') throw badRequest('That is not a WAV file');
    s.state = 'here';
  } catch (err) {
    s.state = 'open';
    throw err;
  }
}
