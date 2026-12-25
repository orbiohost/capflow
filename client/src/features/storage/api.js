import { api } from '@/lib/api';
import { fileFingerprint, finishUpload, sendResumable } from '@/features/dashboard/api';
import { STORAGE_ACCEPT_ALL } from '@/features/studio/formats';
import { probeFile } from './probe';

// What Storage takes: the files the editor can import (the server checks the same list)
export const STORAGE_ACCEPT = STORAGE_ACCEPT_ALL;

export const storageApi = {
  /** { folders, storage: { used, limit, remaining }, accept } */
  list: () => api('/api/storage'),
  /** { used, limit, remaining } bytes, before a batch of uploads */
  room: () => api('/api/storage/room').then((d) => d.storage),
  /** { folder, project, files } */
  folder: (id) => api(`/api/storage/folders/${encodeURIComponent(id)}`),
  createFolder: (name) => api('/api/storage/folders', { method: 'POST', body: { name } }).then((d) => d.folder),
  renameFolder: (id, name) => api(`/api/storage/folders/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } }).then((d) => d.folder),
  /** The id of a Studio project's folder, made when it has none. The editor takes what is put in it into Media. */
  projectFolder: (studioId, name) => api(`/api/storage/studio/${encodeURIComponent(studioId)}/sync`, { method: 'POST', body: { name } }).then((d) => d.folder.id),
  deleteFolder: (id) => api(`/api/storage/folders/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  renameFile: (id, name) => api(`/api/storage/files/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } }).then((d) => d.file),
  deleteFile: (id) => api(`/api/storage/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /**
   * Upload one file into a folder: straight from the browser to S3, then the server lists it.
   * onProgress(fraction 0..1); aborting `signal` cancels it. Resolves with the new file.
   */
  async upload(folderId, file, onProgress, signal) {
    const meta = await probeFile(file).catch(() => ({}));
    // the same file sent to the same folder again (after a dropped connection or a reload)
    // carries on from the parts already sent
    const resumeKey = `storage:${folderId}:${fileFingerprint(file)}`;
    const { token } = await sendResumable({
      resumeKey,
      file,
      signal,
      base: '/api/storage/upload',
      onProgress: ({ fraction }) => onProgress?.(fraction),
      start: (parts) => api('/api/storage/upload/start', { method: 'POST', body: { folderId, name: file.name, size: file.size, parts } }),
    });
    onProgress?.(1);
    const { file: saved } = await finishUpload(resumeKey, () =>
      api('/api/storage/upload/finish', { method: 'POST', body: { token, mime: file.type || null, meta } }),
    );
    return saved;
  },
};
