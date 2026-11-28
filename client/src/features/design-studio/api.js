import { api } from '@/lib/api';

export const designsApi = {
  list: () => api('/api/admin/designs').then((d) => d.designs),
  get: (id) => api(`/api/admin/designs/${id}`).then((d) => d.design),
  create: (body = {}) => api('/api/admin/designs', { method: 'POST', body }).then((d) => d.design),
  save: (id, body) => api(`/api/admin/designs/${id}`, { method: 'PUT', body }).then((d) => d.design),
  publish: (id) => api(`/api/admin/designs/${id}/publish`, { method: 'POST' }).then((d) => d.design),
  unpublish: (id) => api(`/api/admin/designs/${id}/unpublish`, { method: 'POST' }).then((d) => d.design),
  duplicate: (id) => api(`/api/admin/designs/${id}/duplicate`, { method: 'POST' }).then((d) => d.design),
  reorder: (ids) => api('/api/admin/designs/order/all', { method: 'PUT', body: { ids } }),
  remove: (id) => api(`/api/admin/designs/${id}`, { method: 'DELETE' }),
};
