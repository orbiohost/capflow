/*
 * One colour label for every way a file is read. A video's pixels only become the right colours with
 * its label: the matrix (BT.709, BT.601, BT.2020) and the range (standard or full). Many phones and
 * apps write that label only inside the H.264 / HEVC stream, or not at all. The frame decoder reads it
 * there, but a <video> looks at the file's header, finds nothing and guesses: a full-range clip then
 * plays with darker shadows and jumps to its real, lighter picture on pause.
 *
 * So the label is settled once (labelFor), the decoders get it (withLabel), and a <video> gets the
 * file with the label written in its header (forPlaying): only the header is new, the pictures and
 * sound are the same bytes, and the file kept on the device is never changed.
 */
import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';

const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6, bt2020: 9, smpte432: 12 };
const TRANSFER = { bt709: 1, smpte170m: 6, linear: 8, 'iec61966-2-1': 13, pq: 16, hlg: 18 };
const MATRIX = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
const MAX_HEADER = 48 * 1024 * 1024;

const known = (cs) => !!(cs?.matrix && cs.primaries && cs.transfer && cs.fullRange != null);

/** What the file says about its colours, with the gaps filled the way players do: HD is BT.709, smaller is BT.601. */
export function labelFor(cs, width, height) {
  return {
    primaries: cs?.primaries || 'bt709',
    transfer: cs?.transfer || 'bt709',
    matrix: cs?.matrix || (Math.min(width, height) < 720 ? 'smpte170m' : 'bt709'),
    fullRange: !!cs?.fullRange,
  };
}

// (VP9 and AV1 always carry it in the stream, and every reader looks there)
const guessed = (codec) => /^(avc|hvc|hev)/.test(codec || '');

/** The track, with a decoder set-up that names the colours instead of leaving them to a guess. */
export function withLabel(track) {
  if (!track || track.labelled) return track;
  const read = track.getDecoderConfig.bind(track);
  track.labelled = true;
  track.getDecoderConfig = async () => {
    const config = await read();
    if (!config || !guessed(config.codec) || known(config.colorSpace)) return config;
    return { ...config, colorSpace: labelFor(config.colorSpace, config.codedWidth, config.codedHeight) };
  };
  return track;
}

// ---- the header of an MP4 / MOV file ---

const PARENTS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);
const ENTRIES = new Set(['avc1', 'avc3', 'hvc1', 'hev1']);
const ENTRY_HEAD = 86; // a picture entry's own fields, before the boxes in it
const nameAt = (b, at) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** The boxes between two places: [{ type, at, size, head }]. Null when they don't add up. */
function boxes(view, bytes, from, to) {
  const out = [];
  for (let at = from; at + 8 <= to;) {
    let size = view.getUint32(at), head = 8;
    if (size === 1 && at + 16 <= to) (size = Number(view.getBigUint64(at + 8))), (head = 16);
    else if (size === 0) break; // (the zeros QuickTime ends a list with)
    if (size < head || at + size > to) return null;
    out.push({ type: nameAt(bytes, at + 4), at, size, head });
    at += size;
  }
  return out;
}

/** Where the file's moov box is: { at, size }, or null. */
async function findMoov(blob) {
  for (let at = 0, i = 0; at + 8 <= blob.size && i < 64; i++) {
    const v = new DataView(await blob.slice(at, at + 16).arrayBuffer());
    const type = nameAt(new Uint8Array(v.buffer), 4);
    let size = v.getUint32(0);
    if (size === 1 && v.byteLength >= 16) size = Number(v.getBigUint64(8));
    else if (size === 0) size = blob.size - at;
    if (i === 0 && !['ftyp', 'moov', 'wide', 'mdat', 'free', 'skip'].includes(type)) return null;
    if (size < 8) return null;
    if (type === 'moov') return size <= MAX_HEADER && at + size <= blob.size ? { at, size } : null;
    at += size;
  }
  return null;
}

/** The picture entries of a moov without a full label: [{ at, colr, after, parents }]. Null: leave the file alone. */
export function unlabelled(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found = [], tables = [];
  const walk = (from, to, parents) => {
    const list = boxes(view, bytes, from, to);
    if (!list) return false;
    for (const b of list) {
      const inside = [...parents, b.at];
      if (b.head !== 8 && (PARENTS.has(b.type) || b.type === 'stsd')) return false;
      if (b.type === 'mvex') return false; // (in fragments: places are counted another way)
      if (PARENTS.has(b.type)) {
        if (!walk(b.at + 8, b.at + b.size, inside)) return false;
      } else if (b.type === 'stco' || b.type === 'co64') tables.push(b);
      else if (b.type === 'stsd') {
        const entries = boxes(view, bytes, b.at + 16, b.at + b.size);
        if (!entries) return false;
        for (const e of entries) {
          if (!ENTRIES.has(e.type) || e.size < ENTRY_HEAD) continue;
          const kids = boxes(view, bytes, e.at + ENTRY_HEAD, e.at + e.size);
          const codec = kids?.find((k) => k.type === 'avcC' || k.type === 'hvcC');
          if (!codec) return false;
          const colr = kids.find((k) => k.type === 'colr');
          if (colr) {
            // fine as it is: an ICC profile, or three numbers that are none of them "not known" (2)
            const set = (o) => view.getUint16(colr.at + o) !== 2;
            if (!nameAt(bytes, colr.at + 8).startsWith('ncl') || (set(12) && set(14) && set(16))) continue;
          }
          found.push({ colr: colr || null, after: codec.at + codec.size, parents: [...inside, e.at] });
        }
      }
    }
    return true;
  };
  return walk(0, bytes.length, []) ? { found, tables } : null;
}

/** The moov with the label written in. `moovAt`: its place in the file, for the places of what comes after it. */
export function writeLabel(bytes, { found, tables }, label, moovAt) {
  const codes = [PRIMARIES[label.primaries], TRANSFER[label.transfer], MATRIX[label.matrix]];
  if (found.length !== 1 || codes.some((c) => c == null)) return null;
  const [{ colr, after, parents }] = found;
  const box = new Uint8Array(19);
  const bv = new DataView(box.buffer);
  bv.setUint32(0, 19);
  box.set([...'colrnclx'].map((c) => c.charCodeAt(0)), 4);
  codes.forEach((c, i) => bv.setUint16(12 + i * 2, c));
  box[18] = label.fullRange ? 0x80 : 0;
  // (an old label's bytes go, the new one takes its place or follows the codec's own box)
  const at = colr ? colr.at : after, gone = colr ? colr.size : 0, grown = 19 - gone;
  const head = bytes.slice();
  const hv = new DataView(head.buffer);
  for (const p of parents) hv.setUint32(p, hv.getUint32(p) + grown);
  // sound and pictures behind the header have moved up
  const end = moovAt + bytes.length;
  for (const t of tables) {
    const n = hv.getUint32(t.at + 12);
    const wide = t.type === 'co64';
    if (t.at + 16 + n * (wide ? 8 : 4) > t.at + t.size) return null;
    for (let i = 0; i < n; i++) {
      const o = t.at + 16 + i * (wide ? 8 : 4);
      const place = wide ? Number(hv.getBigUint64(o)) : hv.getUint32(o);
      if (place < end) continue;
      if (!wide && place + grown > 0xffffffff) return null;
      if (wide) hv.setBigUint64(o, BigInt(place + grown));
      else hv.setUint32(o, place + grown);
    }
  }
  return [head.subarray(0, at), box, head.subarray(at + gone)];
}

/**
 * The file for a <video>: { blob, misread }. The same one, or with its colour label in the header when
 * that was missing. misread: the label can't be written (MKV, an MP4 in fragments) and what the browser
 * guesses is wrong, so the clip should play from decoded frames.
 */
export async function forPlaying(blob) {
  let input = null;
  try {
    const moov = await findMoov(blob);
    const bytes = moov && new Uint8Array(await blob.slice(moov.at, moov.at + moov.size).arrayBuffer());
    const gaps = bytes && unlabelled(bytes);
    if (gaps && !gaps.found.length) return { blob, misread: false };
    input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    const own = await track?.getDecoderConfig();
    if (!own || !guessed(own.codec) || (!gaps && known(own.colorSpace))) return { blob, misread: false };
    const label = labelFor(own.colorSpace, own.codedWidth, own.codedHeight);
    const parts = gaps && writeLabel(bytes, gaps, label, moov.at);
    if (parts) return { blob: new Blob([blob.slice(0, moov.at), ...parts, blob.slice(moov.at + moov.size)], { type: blob.type }), misread: false };
    return { blob, misread: label.fullRange || label.matrix !== labelFor(null, own.codedWidth, own.codedHeight).matrix };
  } catch (e) {
    console.warn('[studio] colour label not read', e);
    return { blob, misread: false };
  } finally {
    input?.dispose?.();
  }
}
