// Everything the AI Editor's page asks the server, and sending its files. The files go straight into
// the Studio project the video will become, the same way the Studio sends its own (studio/sync.js).
import { api } from '@/lib/api';
import { finishUpload, sendResumable } from '@/features/dashboard/api';

const post = (path, body) => api(`/api/ai${path}`, { method: 'POST', body: body || {} });
const edit = (r) => r.edit;

export const aiApi = {
  home: () => api('/api/ai'),
  saveShop: (shop) => api('/api/ai/shop', { method: 'PUT', body: shop }).then((r) => r.shop),
  saveStyle: (editId, name) => post('/styles', { editId, name }).then((r) => r.style),
  deleteStyle: (id) => api(`/api/ai/styles/${id}`, { method: 'DELETE' }),
  listen: (wav) => fetch('/api/ai/listen', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'audio/wav' }, body: wav }).then(async (r) => {
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'The recording could not be read');
    return d.text;
  }),
  create: (projectId, batchId) => post('/edits', { projectId, batchId }),
  get: (id) => api(`/api/ai/edits/${id}`).then(edit),
  start: (id, body) => post(`/edits/${id}/start`, body).then(edit),
  change: (id, body) => api(`/api/ai/edits/${id}/plan`, { method: 'PUT', body }).then(edit),
  answer: (id, question, answer) => post(`/edits/${id}/answer`, { question, answer }).then(edit),
  scene: (id, scene, wish) => post(`/edits/${id}/scene`, { scene, wish }).then(edit),
  replan: (id, wish) => post(`/edits/${id}/replan`, { wish }).then(edit),
  make: (id) => post(`/edits/${id}/make`).then(edit),
  version: (id, body) => post(`/edits/${id}/version`, body).then(edit),
  finish: (id) => post(`/edits/${id}/finish`).then(edit),
  retry: (id) => post(`/edits/${id}/retry`).then(edit),
  cancel: (id) => post(`/edits/${id}/cancel`).then(edit),
  remove: (id) => api(`/api/ai/edits/${id}`, { method: 'DELETE' }),
};

const KINDS = {
  video: /\.(mp4|m4v|mov|webm|mkv|avi|3gp)$/i,
  audio: /\.(mp3|wav|m4a|aac|ogg|opus|flac)$/i,
  image: /\.(jpe?g|png|webp)$/i,
};
export const AI_ACCEPT = 'video/*,audio/*,image/jpeg,image/png,image/webp,.mkv,.m4a,.opus';
/** video, audio, image, or null for what can't be used. */
export function kindOf(file) {
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) return 'image';
  if (/^(video|audio)\//.test(file.type)) return file.type.split('/')[0];
  return Object.keys(KINDS).find((k) => KINDS[k].test(file.name)) || null;
}

/** Send one file. onProgress(0..1). */
export async function sendFile(projectId, id, file, onProgress) {
  const resumeKey = `studio:${id}`;
  const sent = await sendResumable({
    resumeKey, file, base: '/api/studio/media', concurrency: 4, onProgress: ({ fraction }) => onProgress(fraction),
    start: (parts) => api('/api/studio/media/start', { method: 'POST', body: { projectId, mediaId: id, name: file.name, size: file.size, parts } }),
  });
  if (!sent.exists) await finishUpload(resumeKey, () => api('/api/studio/media/finish', { method: 'POST', body: { token: sent.token } }));
  onProgress(1);
}

/** How long it is and a small picture of it, read on this device. Never fails. */
export function peek(file, kind) {
  const url = URL.createObjectURL(file);
  const draw = (source, w, h) => {
    const k = 240 / Math.max(w, h, 1), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k));
    c.height = Math.max(1, Math.round(h * k));
    c.getContext('2d').drawImage(source, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  };
  return new Promise((resolve) => {
    const done = (v) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(v); };
    const timer = setTimeout(() => done({}), 8000);
    if (kind === 'image') {
      const img = new Image();
      img.onload = () => done({ thumb: draw(img, img.naturalWidth, img.naturalHeight) });
      img.onerror = () => done({});
      img.src = url;
      return;
    }
    const el = document.createElement(kind);
    el.muted = true;
    el.playsInline = true;
    el.preload = 'auto';
    el.onerror = () => done({});
    el.onloadedmetadata = () => {
      const duration = Number.isFinite(el.duration) ? el.duration : 0;
      if (kind === 'audio') return done({ duration });
      el.onseeked = () => { try { done({ duration, thumb: draw(el, el.videoWidth, el.videoHeight) }); } catch { done({ duration }); } };
      el.currentTime = Math.min(1, duration / 3);
    };
    el.src = url;
  });
}

const DRAFT = 'framity:ai-draft';
/** What is being put together, so a reload loses nothing. The files themselves are on the server by then. */
export const draftStore = {
  read: () => { try { return JSON.parse(localStorage.getItem(DRAFT)) || null; } catch { return null; } },
  write: (d) => { try { if (d) localStorage.setItem(DRAFT, JSON.stringify(d)); else localStorage.removeItem(DRAFT); } catch { /* full: it only won't survive a reload */ } },
};

// what was typed or chosen on the dashboard comes along to the page (same tab, no reload)
let carried = null;
export const carry = (value) => { carried = value; };
export const takeCarried = () => { const v = carried; carried = null; return v; };

/** Files shared to Framity from the phone's gallery: public/sw.js keeps them until the page takes them. */
export async function takeShared() {
  if (!('caches' in window)) return [];
  try {
    const cache = await caches.open('framity-shared'), out = [];
    for (const req of await cache.keys()) {
      const res = await cache.match(req);
      const name = decodeURIComponent(res.headers.get('x-name') || 'file');
      out.push(new File([await res.blob()], name, { type: res.headers.get('content-type') || '' }));
      await cache.delete(req);
    }
    return out;
  } catch {
    return [];
  }
}
