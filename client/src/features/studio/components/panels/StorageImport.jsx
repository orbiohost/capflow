'use client';

import { useEffect, useMemo, useState } from 'react';
import { AudioLines, Check, ChevronLeft, ChevronRight, Clapperboard, Film, Folder, HardDrive, Image as ImageIcon, ImagePlay, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { useStudio } from '../../store';
import { formatBytes } from '../../media';
import { importFromStorage } from '../../storage';
import { Btn, Modal } from '../ui';

const TYPE_ICON = { video: Film, audio: AudioLines, image: ImageIcon, gif: ImagePlay, lottie: Sparkles };

/** Pick files from the user's Storage folders and import them into this project's media. onAdded: gets them when they are in. */
export function StorageImportDialog({ onClose, into = '', onAdded }) {
  const docId = useStudio((s) => s.doc.id);
  const media = useStudio((s) => s.doc.media);
  const inProject = useMemo(() => new Set(media.map((m) => m.id)), [media]);
  const [folders, setFolders] = useState(null);
  const [open, setOpen] = useState(null); // folder being browsed
  const [files, setFiles] = useState(null);
  const [picked, setPicked] = useState(() => new Map()); // id -> file
  const [error, setError] = useState(null);

  useEffect(() => {
    api('/api/storage')
      .then((d) => setFolders(d.folders))
      .catch((e) => setError(e.status === 401 ? 'Sign in to use your Storage.' : e.message));
  }, []);

  useEffect(() => {
    if (!open) return;
    setFiles(null);
    api(`/api/storage/folders/${encodeURIComponent(open.id)}`)
      .then((d) => setFiles(d.files))
      .catch((e) => setError(e.message));
  }, [open]);

  const sorted = useMemo(() => {
    if (!folders) return [];
    // this project's own folder first, then the user's folders, then other projects
    const rank = (f) => (f.studioId === docId ? 0 : f.kind === 'project' ? 2 : 1);
    return [...folders].sort((a, b) => rank(a) - rank(b));
  }, [folders, docId]);

  const toggle = (f) =>
    setPicked((p) => {
      const next = new Map(p);
      next.has(f.id) ? next.delete(f.id) : next.set(f.id, f);
      return next;
    });

  const already = (f) => !!f.mediaId && f.folderId === open?.id && open?.studioId === docId && inProject.has(f.mediaId);

  const run = () => {
    const list = [...picked.values()];
    onClose();
    importFromStorage(list, into).then((added) => onAdded?.(added || []));
  };

  return (
    <Modal
      title={open ? open.name : 'Import from Storage'}
      onClose={onClose}
      width={560}
      footer={
        <>
          <span className="st-label mr-auto">{picked.size ? `${picked.size} selected` : 'Files stay in Storage; the project uses them as they are.'}</span>
          <Btn onClick={onClose}>Cancel</Btn>
          <Btn variant="primary" disabled={!picked.size} onClick={run}>
            Import{picked.size ? ` ${picked.size}` : ''}
          </Btn>
        </>
      }
    >
      <div style={{ minHeight: 280, maxHeight: '58vh' }} className="st-scroll -mx-1 px-1">
        {error && <p className="st-label text-center mt-8">{error}</p>}

        {!error && !open && (
          !folders ? (
            <p className="st-label text-center mt-8">Loading your Storage…</p>
          ) : sorted.length === 0 ? (
            <div className="text-center mt-10">
              <HardDrive className="w-7 h-7 mx-auto opacity-50" />
              <p className="st-label mt-2">Nothing in Storage yet. Upload files from Storage in the dashboard.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-1">
              {sorted.map((f) => {
                const Icon = f.kind === 'project' ? Clapperboard : Folder;
                return (
                  <button key={f.id} type="button" className="st-storage-row" onClick={() => setOpen(f)}>
                    <span className="st-storage-icon"><Icon className="w-4 h-4" /></span>
                    <span className="flex-1 min-w-0 text-left">
                      <span className="block truncate font-medium">{f.name}</span>
                      <span className="st-label">
                        {f.studioId === docId ? 'This project · ' : f.kind === 'project' ? 'Project · ' : ''}
                        {f.fileCount} file{f.fileCount === 1 ? '' : 's'}
                      </span>
                    </span>
                    <ChevronRight className="w-4 h-4 opacity-50" />
                  </button>
                );
              })}
            </div>
          )
        )}

        {!error && open && (
          <>
            <button type="button" className="st-storage-back" onClick={() => setOpen(null)}>
              <ChevronLeft className="w-3.5 h-3.5" /> All folders
            </button>
            {!files ? (
              <p className="st-label text-center mt-8">Loading…</p>
            ) : files.length === 0 ? (
              <p className="st-label text-center mt-8">This folder is empty.</p>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {files.map((f) => {
                  const Icon = TYPE_ICON[f.type] || ImageIcon;
                  const done = already(f);
                  const on = picked.has(f.id);
                  return (
                    <button
                      key={f.id}
                      type="button"
                      className="st-storage-tile"
                      data-on={on || undefined}
                      disabled={done}
                      onClick={() => toggle(f)}
                      title={done ? 'Already in this project' : `${f.name} · ${formatBytes(f.size)}`}
                    >
                      <span className="st-storage-thumb">
                        {f.thumb ? <img src={f.thumb} alt="" draggable={false} /> : <Icon className="w-6 h-6 opacity-50" />}
                        {(on || done) && <span className="st-storage-check"><Check className="w-3 h-3" /></span>}
                      </span>
                      <span className="block truncate text-[12px] font-medium mt-1">{f.name}</span>
                      <span className="st-label block truncate">{done ? 'In this project' : formatBytes(f.size)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
