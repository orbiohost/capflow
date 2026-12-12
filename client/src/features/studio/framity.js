/*
 * Bridge from an uploaded Framity project (server) to a Studio project (this device).
 * The video is downloaded once into IndexedDB; the transcript and caption style come along
 * unchanged (captions are tied to that video, see captions.js) and edits are saved back.
 * Each Framity project has at most one Studio edit per account: it gets a fixed id
 * (studioIdFor) and the server knows which edit uses which transcript, so a second device
 * opening the same project gets that edit instead of a new copy. A local link (localStorage)
 * is kept as a fast path and for edits made before the fixed ids.
 */
import { normalizeEngine, readFraming } from '@framity/shared';
import { api } from '@/lib/api';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { editorApi } from '@/features/captions/editor/api';
import { TRANSCRIBING_STATUSES } from '@/features/captions/editor/constants';
import { openDownload } from '@/features/captions/editor/videoCache';
import { captionStyle, emptyCaptions } from './captions';
import { db } from './db';
import { importFile } from './media';
import { ASPECTS, newProject } from './model';
import { clipFromMedia } from './ops';
import { linkCaptionVideo } from './storage';

const linkKey = (capflowId) => `capflow:studio:link:${capflowId}`;

export function linkedStudioId(capflowId) {
  try {
    return localStorage.getItem(linkKey(capflowId));
  } catch {
    return null;
  }
}

export function setLink(capflowId, studioId) {
  try {
    localStorage.setItem(linkKey(capflowId), studioId);
  } catch {}
}

/** The Studio id an edit opened from a caption project gets. */
export const studioIdFor = (capflowId) => `p_cf_${capflowId}`;

/**
 * The Studio edit already made from a caption project: on this device (link, fixed id, or any
 * edit using its transcript), else in the account, made on another device. Null when none.
 * An account that can't be reached throws, so a second copy is never made by mistake.
 */
export async function findStudioEdit(capflowId) {
  for (const id of [linkedStudioId(capflowId), studioIdFor(capflowId)]) {
    if (id && (await db.getProject(id))) return id;
  }
  const local = await db.listProjects();
  const match = local.filter((p) => p.capflowIds?.includes(capflowId)).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))[0];
  if (match) return match.id;
  try {
    const { id } = await api(`/api/studio/projects/by-framity/${encodeURIComponent(capflowId)}`);
    return id;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

export async function fetchFramityProject(capflowId) {
  const { project } = await api(`/api/projects/${capflowId}`);
  return project;
}

export const segmentsOf = (project) => (project.transcript ? JSON.parse(project.transcript).segments ?? [] : []);

export function styleOf(project) {
  try {
    return project.styleConfig ? JSON.parse(project.styleConfig) : {};
  } catch {
    return {};
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BUSY_STATUSES = [...TRANSCRIBING_STATUSES, 'uploading'];
export const isProcessing = (status) => BUSY_STATUSES.includes(status);

/**
 * Where a server project is: { status, errorMessage, progress (0..1, or null while queued), message }.
 * The progress is the running job's own (Project has none: reading project.progress always
 * gave nothing, which is why the bar used to sit at a fixed 50%).
 */
export async function fetchProjectStatus(capflowId) {
  let s;
  try {
    s = await api(`/api/projects/${encodeURIComponent(capflowId)}/status`);
  } catch (e) {
    if (e.status !== 404) throw e;
    // a server from before /status: the full project carries its jobs, newest first
    const p = await fetchFramityProject(capflowId);
    s = { status: p.status, errorMessage: p.errorMessage, job: p.jobs?.[0] ?? null };
  }
  const job = s.job;
  const running = job && (job.status === 'processing' || job.status === 'completed');
  return {
    status: s.status,
    errorMessage: s.errorMessage || null,
    progress: running ? Math.max(0, Math.min(1, (job.progress || 0) / 100)) : s.status === 'queued' ? 0 : null,
    message: running ? job.log || null : s.status === 'queued' ? 'Waiting for a free server…' : null,
  };
}

/** A short label for a server status, for progress screens. */
export const statusLabel = (status) =>
  ({ queued: 'Waiting to transcribe', extracting: 'Preparing audio', transcribing: 'Transcribing', translating: 'Translating captions', uploading: 'Uploading' })[status] || 'Processing';

/**
 * Wait until the server project has finished (re)transcribing / translating; returns it.
 * onProgress(status, fraction 0..1 | null, message | null) every poll.
 */
export async function waitUntilReady(capflowId, onProgress, signal) {
  for (let i = 0; i < 7200; i++) {
    if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { name: 'AbortError' });
    const s = await fetchProjectStatus(capflowId);
    // done either way: minutes may have been used, so the headers reload them
    if (s.status === 'error') {
      notifyUsageChanged();
      throw new Error(s.errorMessage || 'Transcription failed');
    }
    if (!isProcessing(s.status)) {
      if (i > 0) notifyUsageChanged();
      return fetchFramityProject(capflowId);
    }
    onProgress?.(s.status, s.progress, s.message);
    // quick polls at first (short clips finish in seconds), then every 2 s
    await sleep(i < 10 ? 1000 : 2000);
  }
  throw new Error('Timed out waiting for the speech engine');
}

/** Re-transcribe the server project (new language and/or engine) and return it when done. */
export async function retranscribe(capflowId, language, engine, onProgress, signal) {
  await editorApi.retryTranscription(capflowId, language, engine);
  await sleep(1500);
  return waitUntilReady(capflowId, onProgress, signal);
}

/** Translate the server project's captions ("en" | "hi" | "hinglish") and return it when done. */
export async function translate(capflowId, target, onProgress, signal) {
  await editorApi.translateCaptions(capflowId, target);
  await sleep(1500);
  return waitUntilReady(capflowId, onProgress, signal);
}

/** The Studio aspect closest to the video's own shape. */
function closestAspect(w, h) {
  if (!(w > 0 && h > 0)) return '9:16';
  const r = w / h;
  return Object.entries(ASPECTS).sort(([, a], [, b]) => Math.abs(Math.log(a[0] / a[1] / r)) - Math.abs(Math.log(b[0] / b[1] / r)))[0][0];
}

async function readWithProgress(response, expected, onProgress) {
  const total = Number(response.headers.get('content-length')) || expected || 0;
  const reader = response.body.getReader();
  const chunks = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    onProgress?.(total ? loaded / total : 0, loaded);
  }
  return new Blob(chunks, { type: response.headers.get('content-type') || 'video/mp4' });
}

/** Captions for a server project, bound to the Studio media that holds its video. */
export function captionsFromProject(project, mediaId) {
  return {
    ...emptyCaptions(),
    mediaId,
    segments: segmentsOf(project),
    style: captionStyle(styleOf(project)),
    presetId: project.presetId || styleOf(project).presetId || 'hormozi',
    language: project.language || 'auto',
    engine: normalizeEngine(project.modelQuality),
    capflowProjectId: project.id,
  };
}

/** Download the server project's video into the Studio media library. */
export async function downloadProjectVideo(project, onProgress, signal) {
  const url = `/api/media/${project.videoPath.replace('storage/', '')}`;
  const response = await openDownload(url, signal);
  const blob = await readWithProgress(response, project.sizeBytes, onProgress);
  // the uploaded file's own extension (an .mp3 / .m4a upload stays audio); old guess as a fallback
  const ext = /\.([a-z0-9]{2,5})$/i.exec(project.videoPath || '')?.[1]?.toLowerCase() || (blob.type.includes('quicktime') ? 'mov' : blob.type.includes('webm') ? 'webm' : 'mp4');
  const name = `${(project.title || 'video').replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`;
  return importFile(new File([blob], name, { type: blob.type }), '');
}

/**
 * Open (or create) the Studio project for a Framity project. Returns the Studio project id.
 * onProgress(label, fraction)
 */
export async function openInStudio(project, onProgress, signal) {
  const existing = await findStudioEdit(project.id);
  if (existing) {
    setLink(project.id, existing);
    return existing; // the editor pulls it (and its media) from the account if it isn't here yet
  }

  onProgress?.('Loading video', 0);
  const media = await downloadProjectVideo(project, (f) => onProgress?.('Loading video', f), signal);
  onProgress?.('Preparing project', 1);

  // the caption editor's framing (crop to a shape, zoom, offset) becomes the project shape + clip transform
  const framing = readFraming(styleOf(project));
  const aspect = framing.frameAspect !== 'original' ? framing.frameAspect : closestAspect(media.width, media.height);
  const doc = newProject({ name: project.title || 'Untitled project', aspect, fps: [24, 25, 30, 60].includes(Math.round(media.fps)) ? Math.round(media.fps) : 30 });
  // same id on every device: two devices opening it at once end up with one edit, not two
  doc.id = studioIdFor(project.id);
  doc.media.push(media);
  const main = doc.tracks.find((t) => t.main);
  // an audio-only upload (podcast, song) goes on the audio track; captions show over the canvas
  const track = media.type === 'audio' ? doc.tracks.find((t) => t.type === 'audio') || main : main;
  const reframed = framing.frameAspect !== 'original' || framing.videoZoom !== 1 || framing.videoOffsetX || framing.videoOffsetY;
  const clip = clipFromMedia(media, {
    trackId: track.id,
    start: 0,
    fit: reframed ? 'cover' : 'contain',
    transform: { x: framing.videoOffsetX / 100, y: framing.videoOffsetY / 100, scale: framing.videoZoom, rotation: 0, opacity: 1, flipH: false, flipV: false },
  });
  doc.clips.push(clip);
  doc.captions = captionsFromProject(project, media.id);
  // the video is already in the project's Storage folder: point at it instead of syncing a copy
  await linkCaptionVideo({ studioId: doc.id, name: doc.name, captionId: project.id, mediaId: media.id });
  await db.saveProject(doc);
  setLink(project.id, doc.id);
  return doc.id;
}
