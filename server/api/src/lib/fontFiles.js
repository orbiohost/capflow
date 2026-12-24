import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants } from 'node:zlib';
import { config } from '../config.js';

const compress = promisify(brotliCompress);
const packed = new Map(); // file name -> promise of { body, etag }: the fonts never change while the server runs

const pack = async (name) => {
  const file = path.join(config.fontsDir, name);
  const [raw, stat] = await Promise.all([fs.readFile(file), fs.stat(file)]);
  const body = await compress(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9, [constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
  return { body, etag: `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}-br"` };
};

/** Caption fonts as Brotli, about half the size. Anything else (no Brotli, part of a file, unknown name) goes on to express.static. */
export async function compressedFont(req, res, next) {
  const name = req.path.slice(1);
  if (req.method !== 'GET' || req.headers.range || !/^[\w-]+\.ttf$/.test(name)) return next();
  res.vary('Accept-Encoding');
  if (!req.acceptsEncodings('br')) return next();
  try {
    if (!packed.has(name)) packed.set(name, pack(name));
    const { body, etag } = await packed.get(name);
    res.set({ 'Content-Type': 'font/ttf', 'Content-Encoding': 'br', 'Cache-Control': 'public, max-age=86400', ETag: etag });
    return req.fresh ? res.status(304).end() : res.send(body);
  } catch {
    packed.delete(name);
    return next();
  }
}
