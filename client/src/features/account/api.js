import { api } from '@/lib/api';

export const accountApi = {
  get: () => api('/api/account'),
  updateProfile: (body) => api('/api/account/profile', { method: 'PATCH', body }),
  uploadAvatar: (image) => api('/api/account/avatar', { method: 'PUT', body: { image } }),
  signOutOthers: () => api('/api/account/sessions/revoke', { method: 'POST' }),
  disconnectGoogle: () => api('/api/auth/google/disconnect', { method: 'POST' }),
  changePassword:(body) => api('/api/account/password', { method: 'POST', body }),
  usage: (days = 30) => api(`/api/account/usage?days=${days}&tz=${new Date().getTimezoneOffset()}`),
  remove: (body) => api('/api/account', { method: 'DELETE', body }),
};

export const fmtDate = (d) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';

export const inr = (n) => `₹${(Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
