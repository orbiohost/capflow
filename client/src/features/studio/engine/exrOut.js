/*
 * A frame as an OpenEXR file for other compositing programs: the whole picture as R G B A, and every
 * layer on its own beside it ("Title.R", "Title.G"…), as linear light multiplied by its alpha. The
 * frame is composed in 8 bits a colour, so the file has no light above white.
 */
import { clipEnd } from '../model';
import { writeExr } from './exr';

const MOST = 40; // layers in one file
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => { const v = i / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
const UNSEEN = new Set(['audio', 'null', 'camera', 'light', 'adjustment']);

/** The layers the file gets: [{ name, doc | null }], bottom first. null: the captions. */
export function exrLayers(doc, from, to) {
  const tracks = new Map(doc.tracks.map((t, i) => [t.id, { ...t, i }]));
  const solo = doc.clips.some((c) => c.solo) || doc.tracks.some((t) => t.solo);
  const seen = doc.clips.filter((c) => {
    const t = tracks.get(c.trackId);
    return t && t.type !== 'audio' && !UNSEEN.has(c.kind) && !c.hidden && !c.guide && !t.hidden && (!solo || c.solo || t.solo) && c.start < to + 1e-6 && clipEnd(c) > from - 1e-6;
  }).sort((a, b) => tracks.get(b.trackId).i - tracks.get(a.trackId).i || a.start - b.start);
  const used = new Set(['captions']);
  const list = seen.slice(-MOST).map((c) => {
    // dots separate a layer from its channels in these files
    const base = (c.name || c.text?.content || c.kind).replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '').slice(0, 24) || 'Layer';
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base}_${n}`;
    used.add(name.toLowerCase());
    return {
      name,
      doc: {
        ...doc, captions: { ...doc.captions, enabled: false }, tracks: doc.tracks.map((t) => (t.solo ? { ...t, solo: false } : t)),
        clips: doc.clips.map((x) => (x.id === c.id || x.kind === 'camera' || x.kind === 'light' ? (x.solo ? { ...x, solo: false } : x) : { ...x, hidden: true, solo: false })),
      },
    };
  });
  if (doc.captions?.enabled && doc.captions.segments?.length) list.push({ name: 'captions', doc: null });
  return list;
}

/** draw(doc, opts): renders on `canvas` (see-through where nothing is). Resolves to the file as a Blob. */
export async function exrFrame(canvas, doc, layers, draw) {
  const { width, height } = canvas, n = width * height, channels = [];
  const take = (name) => {
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height), out = [0, 1, 2, 3].map(() => new Float32Array(n));
    for (let i = 0, o = 0; i < n; i++, o += 4) {
      const a = data[o + 3] / 255;
      if (!a) continue;
      for (let c = 0; c < 3; c++) out[c][i] = LINEAR[data[o + c]] * a;
      out[3][i] = a;
    }
    out.forEach((data2, c) => channels.push({ name: `${name ? `${name}.` : ''}${'RGBA'[c]}`, data: data2 }));
  };
  await draw(doc, {});
  take('');
  for (const l of layers) {
    await draw(l.doc || doc, l.doc ? {} : { captionsOnly: true });
    take(l.name);
  }
  return writeExr({ width, height, channels, attrs: { software: 'Framity' } });
}
