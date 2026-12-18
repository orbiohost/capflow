// Downloading a file from an address someone else chose (an AI assistant, a user). The server sits
// inside a private network, so an address may only lead to the public internet:
//   - https on its normal port, no user name or password in it
//   - the host name is looked up here, every address it gives must be public, and the connection
//     goes to exactly those addresses (a second lookup could answer differently)
//   - each redirect is checked again from the start
// The file is written to disk as it arrives and cut off at maxBytes.
import dns from 'node:dns';
import fs from 'node:fs';
import https from 'node:https';
import net from 'node:net';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { badRequest, HttpError } from './errors.js';

const MAX_REDIRECTS = 5;
const STALL_MS = 20_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; FramityMedia/1.0)';

const blocked4 = new net.BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked4.addSubnet(address, bits, 'ipv4');

// IPv6: only global unicast, without the ranges that wrap an IPv4 address or are reserved
const public6 = new net.BlockList();
public6.addSubnet('2000::', 3, 'ipv6');
const blocked6 = new net.BlockList();
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) blocked6.addSubnet(address, bits, 'ipv6');

/** Is this IP address on the public internet? */
export function isPublicAddress(address) {
  const family = net.isIP(address);
  if (family === 4) return !blocked4.check(address, 'ipv4');
  if (family === 6) return public6.check(address, 'ipv6') && !blocked6.check(address, 'ipv6');
  return false;
}

const notAllowed = () => badRequest('That address is not on the public internet, so it can\'t be used. Give a public https link to the file.');

/** The address as a URL we are willing to open, or an error in plain words. */
export function checkUrl(value, base) {
  let url;
  try {
    url = new URL(String(value), base);
  } catch {
    throw badRequest('url must be a full address, like https://example.com/photo.jpg');
  }
  if (url.protocol !== 'https:') throw badRequest('Only https links can be used');
  if (url.username || url.password) throw badRequest('Links with a user name or password in them can\'t be used');
  if (url.port) throw badRequest('Links with a port number can\'t be used');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !isPublicAddress(host)) throw notAllowed();
  return url;
}

/** dns.lookup that fails unless every address is public; https connects to what it returns. */
function publicLookup(host, options, done) {
  dns.lookup(host, { ...options, all: true }, (err, addresses) => {
    if (err) return done(err);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) return done(notAllowed());
    if (options.all) return done(null, addresses);
    done(null, addresses[0].address, addresses[0].family);
  });
}

function open(url, signal) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { agent: false, lookup: publicLookup, signal, headers: { 'User-Agent': USER_AGENT, Accept: '*/*', 'Accept-Encoding': 'identity' } }, resolve);
    req.setTimeout(STALL_MS, () => req.destroy(new HttpError(504, 'The website stopped answering. Try again, or use another file.')));
    req.on('error', reject);
  });
}

/** Passes bytes through and stops at `maxBytes`. */
export function limitBytes(maxBytes, message) {
  let size = 0;
  return new Transform({
    transform(chunk, _enc, done) {
      size += chunk.length;
      if (size > maxBytes) done(new HttpError(413, message));
      else done(null, chunk);
    },
  });
}

/** The name a server gives a file (Content-Disposition), else the last part of the address. */
function fileNameOf(url, disposition = '') {
  const wide = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(disposition)?.[1];
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(disposition)?.[1];
  const raw = wide || (plain ? null : url.pathname.split('/').pop());
  if (!raw) return plain || '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** Download `address` into `file`. Resolves to { name }. Throws HttpErrors with words for people. */
export async function downloadTo(address, file, { maxBytes, tooBig, signal }) {
  let url = checkUrl(address);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await open(url, signal);
      const { statusCode: status, headers } = res;
      if ([301, 302, 303, 307, 308].includes(status) && headers.location) {
        res.destroy();
        url = checkUrl(headers.location, url);
        continue;
      }
      if (status !== 200) {
        res.destroy();
        throw new HttpError(422, `The website answered ${status}${status === 401 || status === 403 ? ' (it does not allow this download)' : status === 404 ? ' (there is no such file)' : ''}. Use another link, or another file.`);
      }
      if (Number(headers['content-length']) > maxBytes) {
        res.destroy();
        throw new HttpError(413, tooBig);
      }
      await pipeline(res, limitBytes(maxBytes, tooBig), fs.createWriteStream(file), { signal });
      return { name: fileNameOf(url, headers['content-disposition']) };
    }
    throw new HttpError(422, 'That link redirects too many times');
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (signal?.aborted) throw new HttpError(504, 'The download took too long. Use a smaller version of the file.');
    if (err.code === 'ENOTFOUND' || err.code === 'EAI_AGAIN') throw new HttpError(422, `There is no website at ${url.hostname}`);
    throw new HttpError(502, `The file could not be downloaded from ${url.hostname}. Try again, or use another link.`);
  }
}
