import { api } from '@/lib/api';

// Tools -> Video downloader (server: api/src/routes/imports.js)
export const importsApi = {
  /** { allowed, sites: [{ id, name, on }], maxQuality, concurrent } */
  access: () => api('/api/imports/access'),
  /** Check links: one job per link, status "checking" until the importer has looked */
  check: (urls) => api('/api/imports', { method: 'POST', body: { urls } }).then((d) => d.jobs),
  list: () => api('/api/imports').then((d) => d.jobs),
  get: (id) => api(`/api/imports/${encodeURIComponent(id)}`).then((d) => d.job),
  start: (id, { quality, destination }) =>
    api(`/api/imports/${encodeURIComponent(id)}/start`, { method: 'POST', body: { quality, destination, confirmed: true } }).then((d) => d.job),
  cancel: (id) => api(`/api/imports/${encodeURIComponent(id)}/cancel`, { method: 'POST' }).then((d) => d.job),
  retry: (id) => api(`/api/imports/${encodeURIComponent(id)}/retry`, { method: 'POST' }).then((d) => d.job),
  remove: (id) => api(`/api/imports/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** A plain link: the server redirects to the file, saved under the video's title */
  fileUrl: (id) => `/api/imports/${encodeURIComponent(id)}/file`,
};

/** Statuses that change by themselves (the page keeps polling while any job has one) */
export const MOVING = new Set(['checking', 'queued', 'downloading', 'joining', 'saving']);
