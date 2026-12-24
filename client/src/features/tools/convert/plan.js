/* The sums behind a conversion: sizes, data rates, and whether the picture and sound can simply be copied. No browser needed. */
import { formatOf } from './formats.js';

const even = (n) => Math.max(2, Math.round(n / 2) * 2);
const ratioOf = (shape) => {
  const [w, h] = shape.split(':').map(Number);
  return w / h;
};

/** Bits per pixel and frame that look good with H.264; the newer codecs need less. */
const BPP = { high: 0.13, medium: 0.08, small: 0.045 };
const NEEDS = { avc: 1, vp8: 1.05, hevc: 0.65, vp9: 0.7, av1: 0.55 };

/** The size that comes out: { width, height, changed }. info: width and height as shown (turned upright). */
export function outSize(info, s) {
  const turned = s.rotate % 180 !== 0;
  const w = turned ? info.height : info.width, h = turned ? info.width : info.height;
  let width = w, height = h;
  if (s.shape !== 'keep') {
    const r = ratioOf(s.shape);
    // cut off: the largest part of that shape; bars: the smallest frame of that shape around all of it
    if ((s.fit === 'cover') === w / h > r) width = h * r;
    else height = w / r;
  }
  if (s.side) {
    // never made larger than it is: that adds bytes, not detail
    const k = Math.min(1, s.side / Math.min(width, height));
    width *= k;
    height *= k;
  }
  const changed = Math.abs(width - w) >= 1 || Math.abs(height - h) >= 1;
  return { width: changed || w % 2 || h % 2 ? even(width) : w, height: changed || w % 2 || h % 2 ? even(height) : h, changed };
}

/** The codec to make. auto: the one that plays everywhere for this format. */
export const videoCodec = (info, s) => (s.codec !== 'auto' && formatOf(s.format).video.includes(s.codec) ? s.codec : s.codec === 'keep' && formatOf(s.format).video.includes(info.video) ? info.video : formatOf(s.format).video[0]);

export const outFps = (info, s) => (s.fps && Math.abs(s.fps - info.fps) > 0.02 * s.fps ? s.fps : 0);

export const lengthOf = (info, trim) => Math.max(0.05, trim ? trim.end - trim.start : info.duration);

// (a part that starts later begins between two full frames, so it is made anew)
const fromStart = (trim) => !trim || trim.start < 0.01;
/** The picture goes over as it is: nothing about it changes. */
export function copiesPicture(info, s, trim) {
  const f = formatOf(s.format);
  return fromStart(trim) && f.kind === 'video' && s.quality === 'same' && videoCodec(info, s) === info.video && !outSize(info, s).changed && !(info.width % 2 || info.height % 2) && !s.rotate && !s.flip && !outFps(info, s);
}
/** soundRate: kb/s, 0 = as it is. */
export function copiesSound(info, s, trim) {
  const f = formatOf(s.format);
  return fromStart(trim) && !!info.audio && f.audio?.includes(info.audio) && !s.soundRate && !s.channels && !s.sampleRate && s.quality !== 'size';
}

/** kb/s for the sound: what was asked, else about as good as it was. */
export function soundRate(info, s) {
  if (s.quality === 'size') return Math.min(s.soundRate || 128, 128);
  if (s.soundRate) return s.soundRate;
  const mono = (s.channels || info.channels || 2) === 1;
  const known = info.audioRate ? info.audioRate / 1000 : 192;
  return Math.round(Math.max(mono ? 64 : 128, Math.min(mono ? 128 : 256, known * 1.1)));
}

/** Bits a second for the picture, and the size it needs: { bitrate, width, height }. */
export function pictureRate(info, s, trim) {
  let { width, height } = outSize(info, s);
  const codec = videoCodec(info, s);
  const fps = outFps(info, s) || Math.min(60, info.fps || 30);
  const need = NEEDS[codec] || 1;
  if (s.quality === 'size') {
    const sound = s.sound && info.audio ? soundRate(info, s) * 1000 : 0;
    // (4% for the wrapper and for encoders that aim a little high)
    const bitrate = Math.max(60_000, (s.targetMb * 8e6 * 0.96) / lengthOf(info, trim) - sound);
    // too few bits for this many pixels: a smaller picture looks better than a blocky one
    const least = 0.035 * need;
    const k = Math.min(1, Math.sqrt(bitrate / (width * height * fps * least)));
    if (k < 0.95) {
      const small = Math.max(k, Math.min(1, 240 / Math.min(width, height)));
      width = even(width * small);
      height = even(height * small);
    }
    return { bitrate: Math.round(bitrate), width, height };
  }
  const pixels = width * height;
  const good = (level) => pixels * fps * BPP[level] * need;
  let bitrate = good(s.quality === 'same' ? 'high' : s.quality);
  if (info.videoRate) {
    // the original's own rate, for the pixels and frames that stay and the codec that comes out
    const own = info.videoRate * Math.min(1, pixels / (info.width * info.height)) * Math.min(1, fps / (info.fps || fps)) * (need / (NEEDS[info.video] || 1));
    // (more bits than the original had can't bring anything back)
    if (s.quality === 'same') bitrate = Math.min(Math.max(own * 1.15, good('medium')), pixels * fps * 0.3 * need);
    else bitrate = Math.min(bitrate, own * { high: 1.1, medium: 0.8, small: 0.5 }[s.quality]);
  }
  return { bitrate: Math.round(Math.max(120_000, bitrate)), width, height };
}

/** About how many bytes will come out, or null when that can't be said. */
export function guessBytes(info, s, trim) {
  const f = formatOf(s.format), seconds = lengthOf(info, trim);
  if (f.kind === 'gif' || f.kind === 'image' || !info.duration) return null;
  const sound = info.audio && (f.kind === 'audio' || s.sound)
    ? copiesSound(info, s, trim) ? info.audioRate || 128_000
      : f.id === 'wav' ? (s.sampleRate || info.sampleRate || 48000) * 16 * Math.min(2, s.channels || info.channels || 2)
        : f.id === 'flac' ? (s.sampleRate || info.sampleRate || 48000) * 9 * Math.min(2, s.channels || info.channels || 2) : soundRate(info, s) * 1000
    : 0;
  if (f.kind === 'audio') return Math.round((sound * seconds) / 8);
  if (s.quality === 'size') return Math.min(s.targetMb * 1e6, Math.round(((pictureRate(info, s, trim).bitrate + sound) * seconds) / 8));
  const picture = copiesPicture(info, s, trim) ? info.videoRate || pictureRate(info, s, trim).bitrate : pictureRate(info, s, trim).bitrate;
  return Math.round(((picture + sound) * seconds) / 8);
}
