import { api } from '@/lib/api';

// Tools -> Video downloader (server: api/src/routes/imports.js)
export const importsApi = {
  /** { allowed, sites: [{ id, name, on }], maxQuality, concurrent } */
  access: () => api('/api/imports/access'),
  /** Check links: one job per link, status "checking" until the importer has looked */
  check: (urls) => api('/api/imports', { method: 'POST', body: { urls } }).then((d) => d.jobs),
  /** studioId: only one Studio project's downloads */
  list: (studioId) => api(`/api/imports${studioId ? `?studioId=${encodeURIComponent(studioId)}` : ''}`).then((d) => d.jobs),
  get: (id) => api(`/api/imports/${encodeURIComponent(id)}`).then((d) => d.job),
  /** destination: storage | project (with studioId, projectName, onTimeline) | device; clip: { start, end } for a part, null for the whole video */
  start: (id, { quality, destination, studioId, projectName, onTimeline = false, clip = null }) =>
    api(`/api/imports/${encodeURIComponent(id)}/start`, {
      method: 'POST',
      body: { quality, destination, confirmed: true, ...(destination === 'project' ? { studioId, projectName, onTimeline } : {}), ...(clip ? { clip } : {}) },
    }).then((d) => d.job),
  cancel: (id) => api(`/api/imports/${encodeURIComponent(id)}/cancel`, { method: 'POST' }).then((d) => d.job),
  retry: (id) => api(`/api/imports/${encodeURIComponent(id)}/retry`, { method: 'POST' }).then((d) => d.job),
  remove: (id) => api(`/api/imports/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** A plain link: the server redirects to the file, saved under the video's title */
  fileUrl: (id) => `/api/imports/${encodeURIComponent(id)}/file`,
};

/** Statuses that change by themselves (the page keeps polling while any job has one) */
export const MOVING = new Set(['checking', 'queued', 'downloading', 'joining', 'saving']);

/**
 * Studio projects to add a video to: this device's (some may not be synced yet) and the
 * account's, newest first. [{ id, name, updatedAt }]. Not the ones others shared: a file goes
 * into a folder of this account, which the owner's project never looks at.
 */
export async function studioProjects() {
  const { db } = await import('@/features/studio/db');
  const [local, remote] = await Promise.all([
    db.listProjects().catch(() => []),
    api('/api/studio/projects')
      .then((d) => d.projects)
      .catch(() => []),
  ]);
  const byId = new Map();
  const theirs = new Set(remote.filter((p) => p.shared).map((p) => p.id));
  for (const p of [...remote, ...local].filter((x) => !theirs.has(x.id))) byId.set(p.id, { id: p.id, name: p.name || 'Untitled project', updatedAt: p.updatedAt || 0 });
  return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/** A new, empty Studio project on this device, shaped for the video (9:16 for a tall one). */
export async function createStudioProject(name, { portrait = false } = {}) {
  const [{ db }, { newProject }] = await Promise.all([import('@/features/studio/db'), import('@/features/studio/model')]);
  const doc = newProject({ name: String(name || 'Untitled project').slice(0, 80), aspect: portrait ? '9:16' : '16:9', resolution: '1080p', fps: 30 });
  await db.saveProject(doc);
  return doc;
}
