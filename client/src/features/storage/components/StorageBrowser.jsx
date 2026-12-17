'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines, ChevronRight, Clapperboard, Download, ExternalLink, Film, Folder, FolderPlus, HardDrive, Image as ImageIcon,
  ImagePlay, Lock, MoreHorizontal, Pencil, Search, Sparkles, Trash2, Upload, X,
} from 'lucide-react';
import { notifyUsageChanged } from '@/components/AuthProvider';
import { Button } from '@/components/ui/button';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import StorageBar from '@/features/billing/StorageBar';
import { askForStorage } from '@/features/billing/UpgradeDialog';
import { isStorageFull } from '@/lib/api';
import { STORAGE_ACCEPT, storageApi } from '../api';
import { fileKind } from '../probe';
import { FolderNameDialog } from './FolderNameDialog';

const TYPE_ICON = { video: Film, audio: AudioLines, image: ImageIcon, gif: ImagePlay, lottie: Sparkles };
const GRID = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3';

export function formatBytes(n = 0) {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${n} B`;
}

const formatDuration = (s) => {
  if (!(s > 0)) return null;
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

/** Where a project folder's project opens in the editor. */
export const projectLink = (folder) =>
  folder?.studioId ? `/studio/${encodeURIComponent(folder.studioId)}` : folder?.projectId ? `/studio/open/${encodeURIComponent(folder.projectId)}` : null;

// The open folder lives in the URL (?folder=id), so back/forward and refresh keep it
function useFolderParam() {
  const [folderId, setFolderId] = useState(null);
  useEffect(() => {
    const read = () => setFolderId(new URLSearchParams(window.location.search).get('folder'));
    read();
    window.addEventListener('popstate', read);
    return () => window.removeEventListener('popstate', read);
  }, []);
  const open = useCallback((id) => {
    setFolderId(id);
    window.history.pushState(null, '', id ? `/storage?folder=${encodeURIComponent(id)}` : '/storage');
    window.scrollTo({ top: 0 });
  }, []);
  return [folderId, open];
}

export function StorageBrowser() {
  const [data, setData] = useState(null); // { folders, storage }
  const [folderId, openFolder] = useFolderParam();
  const [query, setQuery] = useState('');
  const [naming, setNaming] = useState(null); // { mode: 'create' | 'rename', folder? }

  const refresh = useCallback(async () => {
    try {
      setData(await storageApi.list());
    } catch (e) {
      toast.error(e.message || 'Could not load your storage');
      setData((d) => d || { folders: [], storage: null });
    }
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const folders = data?.folders || [];
  const folder = folders.find((f) => f.id === folderId) || null;

  // a stale ?folder= (deleted) falls back to the top
  useEffect(() => {
    if (folderId && data && !folder) openFolder(null);
  }, [folderId, data, folder, openFolder]);

  const submitName = async (name) => {
    if (naming.mode === 'rename') {
      await storageApi.renameFolder(naming.folder.id, name);
      return refresh();
    }
    const created = await storageApi.createFolder(name);
    await refresh();
    openFolder(created.id);
  };

  const deleteFolder = async (f) => {
    const sure = await confirmDialog(
      f.fileCount
        ? `Its ${f.fileCount} file${f.fileCount === 1 ? '' : 's'} will be deleted. Projects you imported them into keep using them.`
        : 'This folder is empty.',
      { title: `Delete “${f.name}”?`, confirmLabel: 'Delete folder', danger: true },
    );
    if (!sure) return;
    try {
      await storageApi.deleteFolder(f.id);
      if (folderId === f.id) openFolder(null);
      await refresh();
      notifyUsageChanged();
    } catch (e) {
      toast.error(e.message || 'Could not delete the folder');
    }
  };

  const nameDialog = (
    <FolderNameDialog
      open={!!naming}
      onOpenChange={(o) => !o && setNaming(null)}
      title={naming?.mode === 'rename' ? 'Rename folder' : 'New folder'}
      submitLabel={naming?.mode === 'rename' ? 'Save' : 'Create folder'}
      initialName={naming?.folder?.name ?? ''}
      onSubmit={submitName}
    />
  );

  if (folder) {
    return (
      <>
        <FolderView
          key={folder.id}
          folder={folder}
          onBack={() => openFolder(null)}
          onChanged={refresh}
          onRename={() => setNaming({ mode: 'rename', folder })}
          onDelete={() => deleteFolder(folder)}
        />
        {nameDialog}
      </>
    );
  }

  const q = query.trim().toLowerCase();
  const match = (f) => !q || f.name.toLowerCase().includes(q);
  const projectFolders = folders.filter((f) => f.kind === 'project' && match(f));
  const ownFolders = folders.filter((f) => f.kind !== 'project' && match(f));

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <h1 className="text-[30px] sm:text-[34px] leading-tight font-bold tracking-[-0.025em] text-white">Storage</h1>
          <p className="text-white/50 text-[15px] mt-1">
            Every project gets a folder with the media it uses. Add your own folders to keep files you reuse.
          </p>
        </div>
        <Button variant="primary" size="lg" onClick={() => setNaming({ mode: 'create' })} className="shrink-0">
          <FolderPlus />
          New folder
        </Button>
      </div>

      {data?.storage && <StorageBar storage={data.storage} className="max-w-md mb-8" />}

      <label className="relative block max-w-sm mb-7">
        <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search folders"
          className="w-full h-10 pl-9 pr-3 text-[14px] rounded-[12px] bg-white/[0.06] border border-white/[0.07] text-white placeholder-white/35 outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15"
        />
      </label>

      {!data ? (
        <div className={GRID}>
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="glass-tile rounded-[18px] h-[164px] animate-pulse" />
          ))}
        </div>
      ) : (
        <>
          <section className="mb-10">
            <SectionTitle>My folders</SectionTitle>
            <div className={GRID}>
              {ownFolders.map((f) => (
                <FolderCard key={f.id} folder={f} onOpen={() => openFolder(f.id)} onRename={() => setNaming({ mode: 'rename', folder: f })} onDelete={() => deleteFolder(f)} />
              ))}
              {!q && <NewFolderCard onClick={() => setNaming({ mode: 'create' })} />}
            </div>
          </section>

          <section>
            <SectionTitle>Project folders</SectionTitle>
            {projectFolders.length ? (
              <div className={GRID}>
                {projectFolders.map((f) => (
                  <FolderCard key={f.id} folder={f} onOpen={() => openFolder(f.id)} />
                ))}
              </div>
            ) : (
              <p className="py-8 text-[14px] text-white/40">
                {q ? `No project folder matches “${query}”.` : 'Create a project or upload a video for captions: its folder appears here.'}
              </p>
            )}
          </section>
        </>
      )}

      {nameDialog}
    </div>
  );
}

function SectionTitle({ children }) {
  return <h2 className="mb-3 px-0.5 text-[13px] font-medium text-white/45">{children}</h2>;
}

function FolderCard({ folder, onOpen, onRename, onDelete }) {
  const project = folder.kind === 'project';
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      className="group relative rounded-[18px] glass-tile overflow-hidden cursor-pointer outline-none transition-all duration-200 ease-apple hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-brand/60"
    >
      <div className="relative aspect-[16/9] bg-black/30 flex items-center justify-center overflow-hidden">
        {folder.cover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={folder.cover} alt="" className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
        ) : project ? (
          <Clapperboard className="w-9 h-9 text-brand-soft/70" strokeWidth={1.6} />
        ) : (
          <Folder className="w-10 h-10 text-brand-soft" fill="currentColor" fillOpacity={0.18} strokeWidth={1.6} />
        )}
        {project && (
          <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-black/60 text-white/80 backdrop-blur-md">
            Project
          </span>
        )}
      </div>
      <div className="flex items-center gap-2 p-3 pr-2">
        <span className="flex-1 min-w-0">
          <span className="block text-[13.5px] font-semibold text-white truncate">{folder.name}</span>
          <span className="block text-[12px] text-white/40">
            {folder.fileCount} file{folder.fileCount === 1 ? '' : 's'}
            {folder.size ? ` · ${formatBytes(folder.size)}` : ''}
          </span>
        </span>
        {onRename && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                onClick={(e) => e.stopPropagation()}
                aria-label={`${folder.name} options`}
                className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[0.08] opacity-100 sm:opacity-0 sm:group-hover:opacity-100 data-[state=open]:opacity-100 focus-visible:opacity-100 transition-opacity"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onSelect={onRename}>
                <Pencil />
                Rename
              </DropdownMenuItem>
              <DropdownMenuItem destructive onSelect={onDelete}>
                <Trash2 />
                Delete folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}

function NewFolderCard({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="min-h-[164px] flex flex-col items-center justify-center gap-2 rounded-[18px] border-[1.5px] border-dashed border-white/[0.12] text-white/50 hover:text-white hover:border-white/25 hover:bg-white/[0.03] transition-all"
    >
      <FolderPlus className="w-6 h-6" />
      <span className="text-[13.5px] font-medium">New folder</span>
    </button>
  );
}

// ---- inside a folder ---------------------------------------------------------------------------

function FolderView({ folder, onBack, onChanged, onRename, onDelete }) {
  const [state, setState] = useState(null); // { files, project }
  const [uploads, setUploads] = useState([]); // [{ id, name, fraction, error }]
  const [over, setOver] = useState(false);
  const [query, setQuery] = useState('');
  const input = useRef(null);
  const isProject = folder.kind === 'project';
  const link = projectLink(folder);

  const load = useCallback(async () => {
    try {
      const d = await storageApi.folder(folder.id);
      setState({ files: d.files, project: d.project });
    } catch (e) {
      toast.error(e.message || 'Could not open the folder');
      setState((s) => s || { files: [], project: null });
    }
  }, [folder.id]);
  useEffect(() => {
    load();
  }, [load]);

  const upload = async (list) => {
    const files = [...list];
    const skipped = files.filter((f) => !fileKind(f.name, f.type));
    if (skipped.length) toast.error(`${skipped.map((f) => f.name).slice(0, 3).join(', ')}: not a file the editor can use.`);
    const queue = files.filter((f) => fileKind(f.name, f.type)).map((file) => ({ id: `${file.name}-${file.size}-${Math.random()}`, file }));
    if (!queue.length) return;
    setUploads((u) => [...u, ...queue.map(({ id, file }) => ({ id, name: file.name, fraction: 0 }))]);

    // Each file is checked alone on the server, so first check the whole batch fits: if not, the
    // upgrade window opens once with the total, rather than files failing one by one.
    let asked = false;
    const room = await storageApi.room().catch(() => null);
    const total = queue.reduce((n, { file }) => n + file.size, 0);
    if (room && total > room.limit - room.used) {
      asked = true;
      await askForStorage({ details: { neededBytes: total, usedBytes: room.used, limitBytes: room.limit } });
    }

    for (const { id, file } of queue) {
      const set = (changes) => setUploads((u) => u.map((x) => (x.id === id ? { ...x, ...changes } : x)));
      for (;;) {
        try {
          set({ error: null });
          const saved = await storageApi.upload(folder.id, file, (fraction) => set({ fraction }));
          setState((s) => ({ ...s, files: [saved, ...(s?.files || [])] }));
          setUploads((u) => u.filter((x) => x.id !== id));
        } catch (e) {
          // storage ran out: offer a plan that fits (once per batch); after payment this file
          // goes up again by itself
          if (isStorageFull(e) && !asked) {
            asked = true;
            if (await askForStorage(e)) continue;
          }
          set({ error: e.message || 'Upload failed' });
        }
        break;
      }
    }
    onChanged();
    notifyUsageChanged();
  };

  const removeFile = async (f) => {
    const message = f.mediaId
      ? `It is removed from the project too, along with its clips on the timeline.`
      : isProject
        ? 'It will not be added to the project.'
        : 'Projects you imported it into keep using it.';
    if (!(await confirmDialog(message, { title: `Delete “${f.name}”?`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await storageApi.deleteFile(f.id);
      setState((s) => ({ ...s, files: s.files.filter((x) => x.id !== f.id) }));
      onChanged();
      notifyUsageChanged();
    } catch (e) {
      toast.error(e.message || 'Could not delete the file');
    }
  };

  const renameFile = async (f, name) => {
    try {
      const saved = await storageApi.renameFile(f.id, name);
      setState((s) => ({ ...s, files: s.files.map((x) => (x.id === f.id ? saved : x)) }));
    } catch (e) {
      toast.error(e.message || 'Could not rename the file');
    }
  };

  const q = query.trim().toLowerCase();
  const files = useMemo(() => (state?.files || []).filter((f) => !q || f.name.toLowerCase().includes(q)), [state, q]);
  const total = (state?.files || []).reduce((n, f) => n + (f.size || 0), 0);

  return (
    <div
      className="relative min-h-[60vh]"
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget) && setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        upload(e.dataTransfer.files);
      }}
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 mb-1.5 text-[13px]">
            <button onClick={onBack} className="px-1.5 -ml-1.5 py-0.5 rounded-md text-white/50 hover:text-white transition-colors">
              Storage
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-white/25" />
            <span className="text-white/70 truncate">{folder.name}</span>
          </nav>
          <h1 className="text-[30px] sm:text-[34px] leading-tight font-bold tracking-[-0.025em] text-white truncate">{folder.name}</h1>
          <p className="text-white/50 text-[15px] mt-1 min-h-[1.4em]">
            {state ? `${state.files.length} file${state.files.length === 1 ? '' : 's'} · ${formatBytes(total)}` : ' '}
            {isProject && state ? ' · files added here appear in the project’s Media panel' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {isProject && link && (
            <Button variant="secondary" size="lg" href={link}>
              <ExternalLink />
              Open project
            </Button>
          )}
          {!isProject && (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="secondary" size="lg" aria-label="Folder options">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onSelect={onRename}>
                  <Pencil />
                  Rename folder
                </DropdownMenuItem>
                <DropdownMenuItem destructive onSelect={onDelete}>
                  <Trash2 />
                  Delete folder
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <Button variant="primary" size="lg" onClick={() => input.current?.click()}>
            <Upload />
            Upload
          </Button>
          <input
            ref={input}
            type="file"
            multiple
            accept={STORAGE_ACCEPT}
            className="hidden"
            onChange={(e) => {
              upload(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {uploads.length > 0 && (
        <div className="mb-6 space-y-2 max-w-xl">
          {uploads.map((u) => (
            <div key={u.id} className="glass-tile rounded-[12px] px-3 py-2.5">
              <div className="flex items-center gap-2 text-[13px]">
                <Upload className="w-3.5 h-3.5 text-white/50 shrink-0" />
                <span className="flex-1 truncate text-white/85">{u.name}</span>
                {u.error ? (
                  <button onClick={() => setUploads((x) => x.filter((y) => y.id !== u.id))} aria-label="Dismiss" className="text-white/50 hover:text-white">
                    <X className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <span className="text-white/45 tabular-nums">{Math.round(u.fraction * 100)}%</span>
                )}
              </div>
              {u.error ? (
                <p className="mt-1 text-[12px] text-ios-red">{u.error}</p>
              ) : (
                <div className="h-1 mt-2 rounded-full bg-white/[0.08] overflow-hidden">
                  <div className="h-full rounded-full bg-brand-gradient transition-[width]" style={{ width: `${Math.max(2, u.fraction * 100)}%` }} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {state && state.files.length > 6 && (
        <label className="relative block max-w-sm mb-6">
          <Search className="w-4 h-4 text-white/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search in ${folder.name}`}
            className="w-full h-10 pl-9 pr-3 text-[14px] rounded-[12px] bg-white/[0.06] border border-white/[0.07] text-white placeholder-white/35 outline-none focus:border-brand/60 focus:ring-4 focus:ring-brand/15"
          />
        </label>
      )}

      {!state ? (
        <div className={GRID}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="glass-tile rounded-[16px] h-[170px] animate-pulse" />
          ))}
        </div>
      ) : state.files.length === 0 ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="w-full py-16 px-6 text-center rounded-[22px] border-[1.5px] border-dashed border-white/[0.1] hover:border-white/20 transition-colors"
        >
          <HardDrive className="w-8 h-8 mx-auto text-white/30" strokeWidth={1.6} />
          <p className="mt-3 text-[15px] font-semibold text-white">This folder is empty</p>
          <p className="mt-1 text-[13px] text-white/45">
            {isProject
              ? 'Drop files here: they appear in the project’s Media panel. Media you import in the editor shows up here too.'
              : 'Drop files here, or click to upload. Import them into any project from the editor’s Media panel.'}
          </p>
        </button>
      ) : files.length === 0 ? (
        <p className="py-12 text-center text-sm text-white/50">Nothing matches “{query}”.</p>
      ) : (
        <div className={GRID}>
          {files.map((f) => (
            <FileCard key={f.id} file={f} isProject={isProject} onDelete={() => removeFile(f)} onRename={(name) => renameFile(f, name)} />
          ))}
        </div>
      )}

      {over && (
        <div className="pointer-events-none absolute inset-0 z-10 rounded-[22px] border-2 border-dashed border-brand/70 bg-brand/[0.08] backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 text-white">
          <Upload className="w-7 h-7" />
          <span className="font-semibold">Drop to upload into “{folder.name}”</span>
        </div>
      )}
    </div>
  );
}

function FileCard({ file, isProject, onDelete, onRename }) {
  const Icon = TYPE_ICON[file.type] || ImageIcon;
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(file.name);
  const duration = file.type !== 'image' ? formatDuration(file.duration) : null;
  const canRename = !file.mediaId && !file.locked;
  const status = file.locked
    ? { label: 'Source video', icon: Lock, tip: 'The video the captions were made from. Delete the project to remove it.' }
    : isProject && !file.mediaId
      ? { label: 'Waiting', tip: 'Appears in the project’s Media panel the next time the editor opens it.' }
      : null;

  const submit = (e) => {
    e.preventDefault();
    setRenaming(false);
    if (name.trim() && name.trim() !== file.name) onRename(name.trim());
  };

  return (
    <div className="group glass-tile rounded-[16px] overflow-hidden flex flex-col">
      <a href={file.url} target="_blank" rel="noreferrer" className="relative block aspect-video bg-black/40 overflow-hidden" title={`Open ${file.name}`}>
        {file.thumb ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={file.thumb} alt="" className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/30">
            <Icon className="w-8 h-8" strokeWidth={1.5} />
          </div>
        )}
        <span className="absolute top-2 left-2 w-6 h-6 rounded-md bg-black/60 backdrop-blur-md flex items-center justify-center text-white/85">
          <Icon className="w-3.5 h-3.5" />
        </span>
        {duration && <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-black/70 text-white/85">{duration}</span>}
        {status && (
          <span title={status.tip} className="absolute top-2 right-2 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-black/60 text-white/80 backdrop-blur-md">
            {status.icon && <status.icon className="w-2.5 h-2.5" />}
            {status.label}
          </span>
        )}
      </a>
      <div className="flex items-center gap-1 p-2.5 pr-1.5">
        <div className="flex-1 min-w-0">
          {renaming ? (
            <form onSubmit={submit}>
              <input
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                onBlur={submit}
                onKeyDown={(e) => e.key === 'Escape' && (setName(file.name), setRenaming(false))}
                className="w-full h-7 px-2 rounded-md bg-white/[0.08] border border-white/[0.1] text-[12.5px] text-white outline-none focus:border-brand/60"
              />
            </form>
          ) : (
            <span className="block text-[12.5px] font-medium text-white truncate" title={file.name}>
              {file.name}
            </span>
          )}
          <span className="block text-[11.5px] text-white/40 truncate">
            {[formatBytes(file.size), file.width && file.height ? `${file.width}×${file.height}` : null].filter(Boolean).join(' · ')}
          </span>
        </div>
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button aria-label={`${file.name} options`} className="p-1.5 rounded-lg text-white/40 hover:text-white hover:bg-white/[0.08]">
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem asChild>
              <a href={`${file.url}?download=true`}>
                <Download />
                Download
              </a>
            </DropdownMenuItem>
            {canRename && (
              <DropdownMenuItem onSelect={() => setRenaming(true)}>
                <Pencil />
                Rename
              </DropdownMenuItem>
            )}
            {!file.locked && (
              <DropdownMenuItem destructive onSelect={onDelete}>
                <Trash2 />
                Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

