/*
 * Light look at a file before it goes to Storage: what kind it is, its size on screen, length,
 * and a small thumbnail for the folder view. Anything the browser can't read is simply left out.
 * (The editor does its own full probe when it imports the file.)
 */
import { decodeAnyImage } from '../studio/heic';

export function fileKind(name = '', mime = '') {
  const n = name.toLowerCase();
  if (mime === 'image/gif' || n.endsWith('.gif')) return 'gif';
  if (n.endsWith('.json') || n.endsWith('.lottie')) return 'lottie';
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|bmp|avif|heic|heif)$/.test(n)) return 'image';
  if (mime.startsWith('video/') || /\.(mp4|mov|webm|mkv|m4v|3gp|mts|m2ts|avi)$/.test(n)) return 'video';
  if (mime.startsWith('audio/') || /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/.test(n)) return 'audio';
  return null;
}

const THUMB_W = 320;

function thumbOf(source, w, h) {
  const k = Math.min(1, THUMB_W / w);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
  const url = c.toDataURL('image/jpeg', 0.72);
  c.width = c.height = 0;
  return url;
}

const wait = (el, event, ms = 8000) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), ms);
    el.addEventListener(event, () => (clearTimeout(t), resolve()), { once: true });
    el.addEventListener('error', () => (clearTimeout(t), reject(new Error('unreadable'))), { once: true });
  });

async function probeVideo(file) {
  const url = URL.createObjectURL(file);
  const v = document.createElement('video');
  try {
    v.muted = true;
    v.preload = 'auto';
    v.src = url;
    await wait(v, 'loadedmetadata');
    const duration = Number.isFinite(v.duration) ? v.duration : null;
    const out = { width: v.videoWidth || null, height: v.videoHeight || null, duration };
    if (v.videoWidth) {
      v.currentTime = Math.min((duration || 0) * 0.1, 1);
      await wait(v, 'seeked').catch(() => {});
      out.thumb = thumbOf(v, v.videoWidth, v.videoHeight);
    }
    return out;
  } finally {
    v.removeAttribute('src');
    v.load();
    URL.revokeObjectURL(url);
  }
}

async function probeAudio(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('audio');
  try {
    a.preload = 'metadata';
    a.src = url;
    await wait(a, 'loadedmetadata');
    return { duration: Number.isFinite(a.duration) ? a.duration : null };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeImage(file) {
  const bitmap = await decodeAnyImage(file);
  try {
    return { width: bitmap.width, height: bitmap.height, thumb: thumbOf(bitmap, bitmap.width, bitmap.height) };
  } finally {
    bitmap.close();
  }
}

/** { width?, height?, duration?, thumb? } for a file about to be uploaded. */
export async function probeFile(file) {
  const kind = fileKind(file.name, file.type);
  if (kind === 'video') return probeVideo(file);
  if (kind === 'audio') return probeAudio(file);
  if (kind === 'image' || kind === 'gif') return probeImage(file);
  return {};
}
