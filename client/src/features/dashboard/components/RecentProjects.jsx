'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { AlertTriangle, ChevronRight, Clapperboard, Cloud, CloudOff, CloudUpload, Copy, FileVideo, FolderOpen, LayoutGrid, List, Loader2, Subtitles, Trash2 } from 'lucide-react';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { db, duplicateProject } from '@/features/studio/db';
import { uid } from '@/features/studio/model';
import { deleteRemote, projectSyncState, syncAll } from '@/features/studio/sync';
import { useStudio } from '@/features/studio/store';
import { PROJECT_EXT, importProjectFile, isProjectFile } from '@/features/studio/projectFile';
import { getLanguageLabel } from '@/lib/languages';
import { cn } from '@/lib/cn';

const SHOWN = 12;
const VIEW_KEY = 'capflow:home-view';

function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d < 30 ? `${d} day${d === 1 ? '' : 's'} ago` : new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

const fmtDuration = (sec) => {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};

const ACTIVE = ['queued', 'extracting', 'transcribing', 'translating', 'rendering'];
function captionStatus(status) {
  if (status === 'error') return { dot: 'bg-ios-red', label: 'Error', text: 'text-ios-red' };
  if (ACTIVE.includes(status)) return { dot: 'bg-brand-amber animate-pulse', label: status === 'queued' ? 'Queued' : 'Processing', text: 'text-brand-amber' };
  return { dot: 'bg-ios-green', label: 'Ready', text: 'text-ios-green' };
}

const KIND = {
  captions: { label: 'Captions', icon: Subtitles },
  studio: { label: 'Studio', icon: Clapperboard },
};

// Caption projects (server) and Studio edits (this browser, synced with the account) in one shape, newest first.
// A caption project that a Studio edit uses (opened in the Studio, or made by its "Generate captions")
// is that edit's: it shows once, as the edit, not as a second card.
function toItems(projects, edits, account) {
  const inStudio = new Set(edits.flatMap((e) => e.capflowIds || []));
  const captions = projects.filter((p) => !inStudio.has(p.id)).map((p) => ({
    key: `c_${p.id}`,
    id: p.id,
    kind: 'captions',
    href: `/studio/open/${p.id}`,
    thumb: p.thumbnailPath,
    title: p.title,
    detail: getLanguageLabel(p.language),
    status: captionStatus(p.status),
    sync: 'server', // caption projects live in the account
    length: fmtDuration(p.duration),
    updated: new Date(p.updatedAt || p.createdAt).getTime(),
  }));
  const studio = edits.map((p) => ({
    key: `s_${p.id}`,
    id: p.id,
    kind: 'studio',
    href: `/studio/${p.id}`,
    thumb: p.thumb,
    contain: true, // Studio thumbs keep the project's own shape
    title: p.name,
    detail: [p.settings?.aspect, `${p.clipCount} clip${p.clipCount === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
    aspect: p.settings?.aspect,
    sync: syncBadgeState(projectSyncState(p), account),
    updated: p.updatedAt || 0,
  }));
  return [...captions, ...studio].sort((a, b) => b.updated - a.updated);
}

/** The project's own sync state, seen through the account's: signed out or mid-sync. */
function syncBadgeState(state, account) {
  if (state === 'synced' || state === 'conflict') return state;
  if (account === 'signedOut') return 'signedOut';
  if (account === 'syncing') return 'syncing';
  return state;
}

const SYNC_BADGE = {
  server: { icon: Cloud, color: 'text-ios-green', label: 'Saved in your account' },
  synced: { icon: Cloud, color: 'text-ios-green', label: 'Synced to your account' },
  syncing: { icon: Loader2, color: 'text-white/80', label: 'Syncing to your account…', spin: true },
  pending: { icon: CloudUpload, color: 'text-brand-amber', label: 'Not synced yet: the latest changes are only on this device' },
  local: { icon: CloudOff, color: 'text-brand-amber', label: 'Only on this device: not synced to your account yet' },
  signedOut: { icon: CloudOff, color: 'text-white/60', label: 'Only on this device: sign in to sync it' },
  conflict: { icon: AlertTriangle, color: 'text-ios-red', label: 'Changed on two devices: open it and click Sync to choose a version' },
};

function SyncBadge({ state, className }) {
  const badge = SYNC_BADGE[state];
  if (!badge) return null;
  const Icon = badge.icon;
  return (
    <span className={cn('inline-flex items-center justify-center', className, badge.color)} title={badge.label} aria-label={badge.label} role="img">
      <Icon className={cn('w-3.5 h-3.5', badge.spin && 'animate-spin')} />
    </span>
  );
}

/** Opens a .capflow file as a new Studio project, then goes to it. */
function OpenProjectFile() {
  const router = useRouter();
  const input = useRef(null);
  const [progress, setProgress] = useState(null);
  const open = async (file) => {
    if (!file) return;
    if (!isProjectFile(file)) return toast.error(`Choose a ${PROJECT_EXT} project file`);
    setProgress(0);
    try {
      const { id, missing } = await importProjectFile(file, (_, f) => setProgress(f));
      if (missing.length) toast.error(`${missing.length} file${missing.length === 1 ? ' was' : 's were'} not in the project file and need adding again`);
      router.push(`/studio/${id}`);
    } catch (e) {
      toast.error(e.message);
      setProgress(null);
    }
  };
  return (
    <>
      <button
        type="button"
        onClick={() => input.current?.click()}
        disabled={progress !== null}
        title={`Open a ${PROJECT_EXT} project saved from the Studio`}
        className="inline-flex items-center gap-1.5 h-[34px] px-3 rounded-[11px] text-[13px] font-medium text-white/70 bg-white/[0.05] border border-white/[0.07] hover:text-white hover:bg-white/[0.09] transition-colors disabled:opacity-70"
      >
        {progress !== null ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
        <span className="hidden sm:inline">{progress !== null ? `Opening… ${Math.round(progress * 100)}%` : 'Open project file'}</span>
      </button>
      <input ref={input} type="file" accept={`${PROJECT_EXT},application/zip`} className="hidden" onChange={(e) => (open(e.target.files[0]), (e.target.value = ''))} />
    </>
  );
}

function useView() {
  const [view, setView] = useState('grid');
  useEffect(() => {
    try {
      const saved = localStorage.getItem(VIEW_KEY);
      if (saved === 'grid' || saved === 'list') setView(saved);
    } catch {}
  }, []);
  const change = (next) => {
    setView(next);
    try {
      localStorage.setItem(VIEW_KEY, next);
    } catch {}
  };
  return [view, change];
}

function ViewToggle({ value, onChange }) {
  return (
    <div role="radiogroup" aria-label="Layout" className="inline-flex p-[3px] rounded-[11px] bg-white/[0.05] border border-white/[0.07]">
      {[
        ['grid', LayoutGrid, 'Grid view'],
        ['list', List, 'List view'],
      ].map(([id, Icon, label]) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={value === id}
          aria-label={label}
          title={label}
          onClick={() => onChange(id)}
          className={cn(
            'w-7 h-7 rounded-[8px] inline-flex items-center justify-center transition-all',
            value === id ? 'bg-white/[0.14] text-white shadow-[0_1px_3px_rgba(0,0,0,0.35)]' : 'text-white/55 hover:text-white',
          )}
        >
          <Icon className="w-4 h-4" />
        </button>
      ))}
    </div>
  );
}

function KindTag({ kind, className }) {
  const { label, icon: Icon } = KIND[kind];
  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <Icon className="w-3 h-3" />
      {label}
    </span>
  );
}

// hover actions; duplicate / remove get the whole item and act on its kind
function Actions({ item, duplicate, remove, className, btnClass }) {
  return (
    <div className={className}>
      <button type="button" onClick={() => duplicate(item)} title="Duplicate" aria-label={`Duplicate ${item.title}`} className={btnClass}>
        <Copy className="w-3.5 h-3.5" />
      </button>
      <button type="button" onClick={() => remove(item)} title="Delete" aria-label={`Delete ${item.title}`} className={cn(btnClass, 'hover:text-ios-red')}>
        <Trash2 className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}

// --- grid --------------------------------------------------------------------------

const TILE_GRID = 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3.5';
const CHIP = 'px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold bg-black/65 text-white/90 backdrop-blur-md tabular-nums';
const TILE_BTN = 'w-7 h-7 rounded-lg flex items-center justify-center bg-black/65 backdrop-blur-md text-white/80 hover:text-white hover:bg-black/85 transition-colors';

function Tile({ item, duplicate, remove }) {
  const Fallback = item.kind === 'studio' ? Clapperboard : FileVideo;
  return (
    <div className="group relative min-w-0">
      <Link href={item.href} className="block">
        <div className="relative aspect-[4/5] rounded-[16px] overflow-hidden bg-white/[0.04] border border-white/[0.07] group-hover:border-white/[0.2] transition-colors">
          {item.thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.thumb}
              alt=""
              className={cn('w-full h-full transition-transform duration-300 group-hover:scale-[1.04]', item.contain ? 'object-contain bg-black/60' : 'object-cover')}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Fallback className="w-7 h-7 text-white/20" />
            </div>
          )}
          <div className="absolute top-2 left-2">
            {item.status ? (
              <span className={cn(CHIP, 'inline-flex items-center gap-1.5')}>
                <span className={cn('w-1.5 h-1.5 rounded-full', item.status.dot)} />
                {item.status.label}
              </span>
            ) : (
              <KindTag kind={item.kind} className={CHIP} />
            )}
          </div>
          <SyncBadge state={item.sync} className={cn(CHIP, 'absolute bottom-2 left-2 !px-1')} />
          {(item.length || item.aspect) && <span className={cn(CHIP, 'absolute bottom-2 right-2')}>{item.length || item.aspect}</span>}
        </div>
        <div className="mt-2 px-0.5">
          <div className="text-[13.5px] font-medium text-white/90 truncate group-hover:text-white">{item.title}</div>
          <div className="text-[11.5px] text-white/40 truncate">
            {KIND[item.kind].label} · {ago(item.updated)}
          </div>
        </div>
      </Link>
      <Actions
        item={item}
        duplicate={duplicate}
        remove={remove}
        btnClass={TILE_BTN}
        className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
      />
    </div>
  );
}

// --- list --------------------------------------------------------------------------

const ROW_BTN = 'p-1.5 rounded-lg text-white/45 hover:text-white/85 hover:bg-white/[0.08] transition-colors';

function Row({ item, duplicate, remove }) {
  const Fallback = item.kind === 'studio' ? Clapperboard : FileVideo;
  return (
    <li className="group flex items-center gap-4 px-2.5 py-2 rounded-[12px] hover:bg-white/[0.05] transition-colors">
      <Link href={item.href} className="flex items-center gap-3.5 flex-1 min-w-0">
        <div className="shrink-0 w-[52px] h-10 rounded-[8px] overflow-hidden bg-black/50 border border-white/[0.06]">
          {item.thumb ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={item.thumb} alt="" className={cn('w-full h-full', item.contain ? 'object-contain' : 'object-cover')} />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Fallback className="w-4 h-4 text-white/25" />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[14px] font-medium text-white truncate group-hover:text-brand-soft transition-colors">{item.title}</span>
            <SyncBadge state={item.sync} className="shrink-0" />
          </div>
          <div className="text-[12px] text-white/45 truncate">{item.detail}</div>
        </div>
      </Link>
      <KindTag kind={item.kind} className="hidden sm:inline-flex w-20 shrink-0 text-[12.5px] text-white/55" />
      <div className="hidden sm:block w-24 shrink-0 text-[12.5px]">
        {item.status ? (
          <span className={cn('inline-flex items-center gap-1.5', item.status.text)}>
            <span className={cn('w-1.5 h-1.5 rounded-full', item.status.dot)} />
            {item.status.label}
          </span>
        ) : (
          <span className="text-white/30">—</span>
        )}
      </div>
      <div className="hidden md:block w-12 shrink-0 text-right text-[12.5px] text-white/50 tabular-nums">{item.length || '—'}</div>
      <div className="hidden lg:block w-28 shrink-0 text-right text-[12.5px] text-white/45">{ago(item.updated)}</div>
      <div className="w-[54px] shrink-0 flex justify-end">
        <Actions
          item={item}
          duplicate={duplicate}
          remove={remove}
          btnClass={ROW_BTN}
          className="flex items-center gap-0.5 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity"
        />
      </div>
    </li>
  );
}

function ListView({ items, duplicate, remove }) {
  return (
    <>
      <div className="hidden sm:flex items-center gap-4 px-2.5 pb-2 mb-1 border-b border-white/[0.06] text-[11px] font-semibold uppercase tracking-wider text-white/35">
        <div className="flex-1 pl-[66px]">Name</div>
        <div className="w-20">Type</div>
        <div className="w-24">Status</div>
        <div className="hidden md:block w-12 text-right">Length</div>
        <div className="hidden lg:block w-28 text-right">Edited</div>
        <div className="w-[54px]" />
      </div>
      <ul className="space-y-0.5">
        {items.map((item) => (
          <Row key={item.key} item={item} duplicate={duplicate} remove={remove} />
        ))}
      </ul>
    </>
  );
}

function Skeletons() {
  return (
    <div className={TILE_GRID}>
      {Array.from({ length: 5 }, (_, i) => (
        <div key={i}>
          <div className="aspect-[4/5] rounded-[16px] bg-white/[0.04] animate-pulse" />
          <div className="mt-2 h-3.5 w-3/4 rounded bg-white/[0.05] animate-pulse" />
        </div>
      ))}
    </div>
  );
}

// --- section -------------------------------------------------------------------------

/** All recent work in one place: caption projects and Studio edits together, newest first. */
export function RecentProjects({ projects, loading, duplicate: duplicateCaption, remove: removeCaption, onUpload }) {
  const [view, setView] = useView();
  const [edits, setEdits] = useState(null);
  const [showAll, setShowAll] = useState(false);

  // Studio edits live in this browser (IndexedDB). Show those straight away, then sync with the
  // account (new edits from other devices come down, changes made here go up) and reload.
  const loadEdits = () =>
    db
      .listProjects()
      .then(setEdits)
      .catch(() => setEdits([]));
  useEffect(() => {
    const sync = () => syncAll().then((changed) => changed && loadEdits());
    loadEdits().then(sync);
    // back on this tab: pick up what the other device did meanwhile
    const onVisible = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const duplicate = async (item) => {
    if (item.kind === 'captions') return duplicateCaption(item.id);
    try {
      await duplicateProject(item.id, uid);
      await loadEdits();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not duplicate the edit');
    }
  };

  const remove = async (item) => {
    if (item.kind === 'captions') return removeCaption(item.id);
    const sure = await confirmDialog("Its media is removed from this device and from your account, on all your devices. This can't be undone.", {
      title: `Delete "${item.title}"?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!sure) return;
    await db.deleteProject(item.id);
    setEdits((list) => (list || []).filter((p) => p.id !== item.id));
    deleteRemote(item.id).catch((e) => toast.error(`Deleted here, but not from your account: ${e.message}`));
  };

  // re-reads every card's sync state when a sync starts or ends
  const account = useStudio((s) => s.sync?.state);
  const syncedAt = useStudio((s) => s.sync?.at);
  const items = useMemo(() => toItems(projects, edits || [], account), [projects, edits, account, syncedAt]);
  const ready = !loading && edits !== null;
  const shown = showAll ? items : items.slice(0, SHOWN);

  let body;
  if (!ready) body = <Skeletons />;
  else if (!items.length)
    body = (
      <div className="py-8 rounded-[16px] border border-dashed border-white/[0.1] text-center text-[14px] text-white/40">
        Nothing here yet.{' '}
        <button type="button" onClick={() => onUpload()} className="text-brand-soft font-medium hover:underline">
          Upload your first video
        </button>
      </div>
    );
  else if (view === 'list') body = <ListView items={shown} duplicate={duplicate} remove={remove} />;
  else
    body = (
      <div className={TILE_GRID}>
        {shown.map((item) => (
          <Tile key={item.key} item={item} duplicate={duplicate} remove={remove} />
        ))}
      </div>
    );

  return (
    <section className="mt-9" aria-labelledby="recent-heading">
      <div className="flex items-center gap-2.5 mb-4">
        <h2 id="recent-heading" className="text-[18px] font-bold tracking-[-0.02em] text-white mr-auto">
          Recent
          {ready && items.length > 0 && <span className="ml-2 text-[13px] font-medium text-white/35 tabular-nums">{items.length}</span>}
        </h2>
        <OpenProjectFile />
        <ViewToggle value={view} onChange={setView} />
      </div>

      {body}

      {ready && items.length > SHOWN && (
        <div className="mt-5 flex justify-center gap-2">
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="inline-flex items-center gap-1 h-9 px-4 rounded-full text-[13px] font-medium text-white/70 bg-white/[0.05] border border-white/[0.07] hover:text-white hover:bg-white/[0.09] transition-colors"
          >
            {showAll ? 'Show less' : `Show all ${items.length}`}
            <ChevronRight className={cn('w-4 h-4 transition-transform', showAll ? '-rotate-90' : 'rotate-90')} />
          </button>
          <Link
            href="/projects"
            className="inline-flex items-center gap-1 h-9 px-4 rounded-full text-[13px] font-medium text-white/55 hover:text-white transition-colors"
          >
            Caption projects & folders <ChevronRight className="w-4 h-4" />
          </Link>
        </div>
      )}
    </section>
  );
}
