/*
 * Footage settings of a media entry ("Interpret Footage"), used wherever the media is.
 *   media.seq       an image sequence (type 'gif', its blob holds the picture files): { count, fps, loop, first, missing }
 *   media.alphaMode how see-through pixels are read, for pictures and sequences: undefined (straight) |
 *                   'ignore' | { matte: '#rrggbb' } (colours already mixed with that colour)
 *   media.profile   the camera's log or HDR profile: one of PROFILES (videos and pictures)
 */
import { exactFps } from './frameRate.js';

/** Camera pictures that need turning into ordinary ones (media.profile), and the looks of settings.view. */
export const PROFILES = [['slog3', 'Sony S-Log3 / S-Gamut3.Cine'], ['logc3', 'ARRI LogC3 / Wide Gamut'], ['vlog', 'Panasonic V-Log / V-Gamut'], ['clog3', 'Canon C-Log3 / Cinema Gamut'], ['flog', 'Fujifilm F-Log / Rec.2020'], ['pq', 'HDR10 (PQ) / Rec.2020'], ['hlg', 'HLG / Rec.2020']];
export const VIEWS = [['', 'None'], ['aces', 'ACES film look'], ['soft', 'Soft highlights']];
export const canSetProfile = (m) => ['image', 'video'].includes(m?.type);

export const isSequence = (m) => !!m?.seq;
export const canSetAlpha = (m) => ['image', 'gif'].includes(m?.type);
export const sequenceDuration = (seq) => (seq.count / seq.fps) * (seq.loop || 1);

/** Change a media entry's footage settings (in place): { fps, loop, alpha }. */
export function setFootage(media, { fps, loop, alpha, profile } = {}) {
  if (profile !== undefined && canSetProfile(media)) {
    if (PROFILES.some(([id]) => id === profile)) media.profile = profile;
    else delete media.profile;
  }
  if (media.seq && (fps !== undefined || loop !== undefined)) {
    media.seq = { ...media.seq, ...(fps !== undefined ? { fps: exactFps(fps, media.seq.fps) } : {}), ...(loop !== undefined ? { loop: Math.max(1, Math.min(1000, Math.round(loop) || 1)) } : {}) };
    media.duration = sequenceDuration(media.seq);
  }
  if (alpha !== undefined && canSetAlpha(media)) {
    if (alpha === 'straight' || !alpha) delete media.alphaMode;
    else media.alphaMode = alpha === 'ignore' ? 'ignore' : { matte: /^#[0-9a-f]{6}$/i.test(alpha.matte || '') ? alpha.matte : '#000000' };
  }
  return media;
}

const NUMBERED = /^(.*?)(\d+)\.([a-z0-9]+)$/i;
/**
 * Numbered pictures that belong together: [{ name, ext, first, files: [file or null] }], and the
 * files left over. A number that is missing is null (the picture before it is held).
 */
export function findSequences(files, isPicture, min = 3) {
  const groups = new Map(), rest = [];
  for (const f of files) {
    const m = isPicture(f) && NUMBERED.exec(f.name);
    if (!m) { rest.push(f); continue; }
    const key = `${m[1]}|${m[3].toLowerCase()}`;
    if (!groups.has(key)) groups.set(key, { name: m[1], ext: m[3], items: [] });
    groups.get(key).items.push([Number(m[2]), f]);
  }
  const sequences = [];
  for (const g of groups.values()) {
    g.items.sort((a, b) => a[0] - b[0]);
    const first = g.items[0][0], span = g.items.at(-1)[0] - first + 1;
    const twice = g.items.some(([n], i) => i && n === g.items[i - 1][0]);
    // mostly there: IMG_0012 and IMG_4711 are photos, not a film
    if (g.items.length < min || twice || g.items.length < span * 0.6) { rest.push(...g.items.map(([, f]) => f)); continue; }
    const list = Array(span).fill(null);
    for (const [n, f] of g.items) list[n - first] = f;
    sequences.push({ name: g.name.replace(/[\s._-]+$/, '') || 'Sequence', ext: g.ext, first, files: list });
  }
  return { sequences, rest };
}
