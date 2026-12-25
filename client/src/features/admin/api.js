import { api } from '@/lib/api';

const qs = (params = {}) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== ''));
  const s = new URLSearchParams(clean).toString();
  return s ? `?${s}` : '';
};

export const adminApi = {
  overview: () => api('/api/admin/overview'),

  // reel templates (made in the Studio editor, published here)
  reelTemplates: () => api('/api/admin/reel-templates').then((d) => d.templates || []),
  reelTemplate: (id) => api(`/api/admin/reel-templates/${id}`),
  createReelTemplate: (body) => api('/api/admin/reel-templates', { method: 'POST', body }).then((d) => d.template),
  replaceReelTemplate: (id, body) => api(`/api/admin/reel-templates/${id}`, { method: 'PUT', body }).then((d) => d.template),
  updateReelTemplate: (id, body) => api(`/api/admin/reel-templates/${id}`, { method: 'PATCH', body }).then((d) => d.template),
  publishReelTemplate: (id) => api(`/api/admin/reel-templates/${id}/publish`, { method: 'POST' }).then((d) => d.template),
  unpublishReelTemplate: (id) => api(`/api/admin/reel-templates/${id}/unpublish`, { method: 'POST' }).then((d) => d.template),
  orderReelTemplates: (ids) => api('/api/admin/reel-templates/order', { method: 'PUT', body: { ids } }),
  deleteReelTemplate: (id) => api(`/api/admin/reel-templates/${id}`, { method: 'DELETE' }),

  users: (params) => api(`/api/admin/users${qs(params)}`),
  user: (id) => api(`/api/admin/users/${id}`),
  updateUser: (id, body) => api(`/api/admin/users/${id}`, { method: 'PATCH', body }),
  deleteUser: (id) => api(`/api/admin/users/${id}`, { method: 'DELETE' }),

  plans: () => api('/api/admin/plans'),
  createPlan: (body) => api('/api/admin/plans', { method: 'POST', body }),
  updatePlan: (id, body) => api(`/api/admin/plans/${id}`, { method: 'PATCH', body }),
  deletePlan: (id) => api(`/api/admin/plans/${id}`, { method: 'DELETE' }),

  settings: () => api('/api/admin/settings'),
  saveBilling: (body) => api('/api/admin/settings/billing', { method: 'PUT', body }),
  saveCosts: (body) => api('/api/admin/settings/costs', { method: 'PUT', body }),

  aiEditor: () => api('/api/admin/ai'),
  saveAiEditor: (settings) => api('/api/admin/ai', { method: 'PUT', body: settings }),
  aiSkills: () => api('/api/admin/ai-skills'),
  aiSkill: (id) => api(`/api/admin/ai-skills/${id}`).then((d) => d.skill),
  /** aiSkillCall('hook/publish', 'POST') and the like: the routes are listed in routes/admin/aiSkills.js. */
  aiSkillCall: (path, method = 'GET', body) => api(`/api/admin/ai-skills/${path}`, { method, ...(body ? { body } : {}) }),
  transcription: () => api('/api/admin/transcription'),
  downloader: (q = '') => api(`/api/admin/downloader${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  saveDownloader: (settings) => api('/api/admin/downloader', { method: 'PUT', body: settings }),
  testDownloader: () => api('/api/admin/downloader/test', { method: 'POST' }),
  removeDownload: (id, q = '') => api(`/api/admin/downloader/jobs/${id}/remove${q ? `?q=${encodeURIComponent(q)}` : ''}`, { method: 'POST' }),
  saveTranscription: (settings) => api('/api/admin/transcription', { method: 'PUT', body: settings }),

  customization: () => api('/api/admin/customization').then((d) => d.site),
  saveCustomization: (site) => api('/api/admin/customization', { method: 'PUT', body: site }).then((d) => d.site),

  invoices: (params) => api(`/api/admin/invoices${qs(params)}`),
  invoice: (id) => api(`/api/admin/invoices/${id}`),
  createInvoice: (body) => api('/api/admin/invoices', { method: 'POST', body }),
  updateInvoice: (id, body) => api(`/api/admin/invoices/${id}`, { method: 'PATCH', body }),
  gst: (params) => api(`/api/admin/gst${qs(params)}`),
  stuckPayments: () => api('/api/admin/payments'),
  retryPayment: (id) => api(`/api/admin/payments/${id}/retry`, { method: 'POST' }),

  jobs: (params) => api(`/api/admin/jobs${qs(params)}`),
  retryJob: (id) => api(`/api/admin/jobs/${id}/retry`, { method: 'POST' }),
};

// Turns rows into a CSV download, for the accountant
export function downloadCsv(filename, rows) {
  const escape = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = rows.map((r) => r.map(escape).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const inr = (n, decimals = 0) =>
  `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;

export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

// "2026-11" -> "Nov 26"
export const fmtMonth = (key) => {
  const [y, m] = key.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
};
