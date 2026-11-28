import { api } from '@/lib/api';
import { sendMultipart, sendToS3, StorageBlockedError } from '@/features/dashboard/api';
import { probeFile } from './probe';

// What Storage takes: the files the editor can import (the server checks the same list)
export const STORAGE_ACCEPT = 'video/*,audio/*,image/*,.gif,.json,.lottie,.mkv,.mov,.heic,.heif,.mts,.m2ts,.3gp';

// the bucket refused PUT once (its CORS rule lacks it): single POSTs for the rest of the visit
let partsBlocked = false;

export const storageApi = {
  /** { folders, storage: { used, limit, remaining }, accept } */
  list: () => api('/api/storage'),
  /** { folder, project, files } */
  folder: (id) => api(`/api/storage/folders/${encodeURIComponent(id)}`),
  createFolder: (name) => api('/api/storage/folders', { method: 'POST', body: { name } }).then((d) => d.folder),
  renameFolder: (id, name) => api(`/api/storage/folders/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } }).then((d) => d.folder),
  deleteFolder: (id) => api(`/api/storage/folders/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  renameFile: (id, name) => api(`/api/storage/files/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } }).then((d) => d.file),
  deleteFile: (id) => api(`/api/storage/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  /**
   * Upload one file into a folder: straight from the browser to S3, then the server lists it.
   * onProgress(fraction 0..1). Resolves with the new file.
   */
  async upload(folderId, file, onProgress) {
    const meta = await probeFile(file).catch(() => ({}));
    const start = (parts) => api('/api/storage/upload/start', { method: 'POST', body: { folderId, name: file.name, size: file.size, parts } });
    const progress = ({ fraction }) => onProgress?.(fraction);
    let started = await start(!partsBlocked);
    if (started.upload.method === 'multipart') {
      try {
        await sendMultipart(started.upload, started.token, file, progress, { base: '/api/storage/upload' });
      } catch (e) {
        if (!(e instanceof StorageBlockedError)) throw e;
        partsBlocked = true;
        started = await start(false);
        await sendToS3(started.upload, file, progress);
      }
    } else {
      await sendToS3(started.upload, file, progress);
    }
    onProgress?.(1);
    const { file: saved } = await api('/api/storage/upload/finish', { method: 'POST', body: { token: started.token, mime: file.type || null, meta } });
    return saved;
  },
};
