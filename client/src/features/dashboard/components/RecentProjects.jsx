'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDownUp,
  Check,
  ChevronDown,
  Clapperboard,
  Cloud,
  CloudOff,
  CloudUpload,
  Copy,
  FileVideo,
  FolderOpen,
  LayoutGrid,
  List,
  HardDrive,
  Loader2,
  MoreVertical,
  SquareArrowOutUpRight,
  Subtitles,
  Trash2,
} from 'lucide-react';
import { confirmDialog, toast } from '@/components/ui/dialogs';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { db, duplicateProject } from '@/features/studio/db';
import { uid } from '@/features/studio/model';
import { deleteRemote, projectSyncState, sharedInfo, syncAll } from '@/features/studio/sync';
import { useStudio } from '@/features/studio/store';
import { PROJECT_ACCEPT, PROJECT_EXT, importProjectFile, isProjectFile } from '@/features/studio/projectFile';
import { getLanguageLabel } from '@/lib/languages';
import { cn } from '@/lib/cn';

const SHOWN = 12;
const VIEW_KEY = 'capflow:home-view';
const SORT_KEY = 'capflow:home-sort';

function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  if (d === 1) return 'yesterday';
  return d < 30 ? `${d} days ago` : new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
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
    shared: sharedInfo(p.id),
    key: `s_${p.id}`,
    id: p.id,
    kind: 'studio',
    href: `/studio/${p.id}`,
    thumb: p.thumb,
    title: p.name,
    detail: [p.settings?.aspect, `${p.clipCount} clip${p.clipCount === 1 ? '' : 's'}`].filter(Boolean).join(' · '),
    clips: `${p.clipCount} clip${p.clipCount === 1 ? '' : 's'}`,
    aspect: p.settings?.aspect === 'custom' && p.settings.width ? `${p.settings.width}×${p.settings.height}` : p.settings?.aspect,
    resolution: p.settings?.resolution,
    length: fmtDuration(p.duration),
    sync: syncBadgeState(projectSyncState(p), account),
    updated: p.updatedAt || 0,
  }));
  return [...captions, ...studio].sort((a, b) => b.updated - a.updated);
}

/** The project's own sync state, seen through the account's: signed out or mid-sync. */
function syncBadgeState(state, account) {
  if (state === 'synced' || state === 'conflict' || state === 'storageFull') return state;
  if (account === 'signedOut') return 'signedOut';
  if (account === 'syncing') return 'syncing';
  return state;
}

const SYNC_BADGE = {
  server: { icon: Cloud, color: 'text-white/35', label: 'Saved in your account' },
  synced: { icon: Cloud, color: 'text-white/35', label: 'Synced to your account' },
  syncing: { icon: Loader2, color: 'text-white/60', label: 'Syncing to your account…', spin: true },
  pending: { icon: CloudUpload, color: 'text-brand-amber', label: 'Not synced yet: the latest changes are only on this device' },
  local: { icon: CloudOff, color: 'text-brand-amber', label: 'Only on this device: not synced to your account yet' },
  signedOut: { icon: CloudOff, color: 'text-white/50', label: 'Only on this device: sign in to sync it' },
  conflict: { icon: AlertTriangle, color: 'text-ios-red', label: 'Changed on two devices: open it and click Sync to choose a version' },
  storageFull: { icon: HardDrive, color: 'text-ios-red', label: 'Storage full: the timeline is synced, but some files wait for room. Open it and click Sync to upgrade or free up space' },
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

// --- toolbar -------------------------------------------------------------------------

const TOOL_BTN =
  'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12.5px] font-medium text-white/70 bg-white/[0.05] border border-white/[0.07] hover:text-white hover:bg-white/[0.09] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60';

/** Opens a .framity file as a new Studio project, then goes to it. */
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
        aria-label="Open project file"
        className={cn(TOOL_BTN, 'disabled:opacity-70')}
      >
        {progress !== null ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
        <span className="hidden md:inline">{progress !== null ? `Opening… ${Math.round(progress * 100)}%` : 'Open file'}</span>
      </button>
      <input ref={input} type="file" accept={PROJECT_ACCEPT} className="hidden" onChange={(e) => (open(e.target.files[0]), (e.target.value = ''))} />
    </>
  );
}

/** A choice kept in this browser between visits. */
function useSaved(key, initial, allowed) {
  const [value, setValue] = useState(initial);
  useEffect(() => {
    try {
      const saved = localStorage.getItem(key);
      if (allowed.includes(saved)) setValue(saved);
    } catch {}
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once; later changes go through `change`
  }, []);
  const change = (next) => {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {}
  };
  return [value, change];
}

const SORTS = {
  edited: { label: 'Last edited', sort: (a, b) => b.updated - a.updated },
  name: { label: 'Name', sort: (a, b) => (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base', numeric: true }) },
  type: { label: 'Type', sort: (a, b) => a.kind.localeCompare(b.kind) || b.updated - a.updated },
};

function SortMenu({ value, onChange }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={TOOL_BTN} aria-label={`Sort by ${SORTS[value].label}`}>
        <ArrowDownUp className="w-3.5 h-3.5 sm:hidden" />
        <span className="hidden sm:inline">{SORTS[value].label}</span>
        <ChevronDown className="hidden sm:block w-3.5 h-3.5 text-white/45" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[10rem]">
        <DropdownMenuLabel>Sort by</DropdownMenuLabel>
        {Object.entries(SORTS).map(([id, s]) => (
          <DropdownMenuItem key={id} onSelect={() => onChange(id)}>
            <Check className={cn(value === id ? 'opacity-100' : 'opacity-0')} />
            {s.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ViewToggle({ value, onChange }) {
  return (
    <div role="radiogroup" aria-label="Layout" className="inline-flex p-[2px] rounded-lg bg-white/[0.05] border border-white/[0.07]">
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
            'w-7 h-[26px] rounded-md inline-flex items-center justify-center transition-colors',
            value === id ? 'bg-white/[0.12] text-white' : 'text-white/45 hover:text-white',
          )}
        >
          <Icon className="w-[15px] h-[15px]" />
        </button>
      ))}
    </div>
  );
}

// --- shared bits ---------------------------------------------------------------------

/** Open / duplicate / delete behind a ⋮ button. */
function ItemMenu({ item, duplicate, remove, className }) {
  const router = useRouter();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`More actions for ${item.title}`}
        className={cn(
          'w-7 h-7 shrink-0 rounded-md inline-flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.08] data-[state=open]:text-white data-[state=open]:bg-white/[0.08] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-brand/60',
          className,
        )}
      >
        <MoreVertical className="w-4 h-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[11rem]">
        <DropdownMenuItem onSelect={() => router.push(item.href)}>
          <SquareArrowOutUpRight />
          Open
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => duplicate(item)}>
          <Copy />
          Duplicate
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem destructive onSelect={() => remove(item)}>
          <Trash2 />
          {item.shared ? 'Leave' : 'Delete'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A project's picture: kept whole (most are vertical) over a blurred copy that fills the frame. */
function Thumb({ item, className, icon = 'w-7 h-7', zoom }) {
  const Fallback = item.kind === 'studio' ? Clapperboard : FileVideo;
  return (
    <div className={cn('relative overflow-hidden bg-[#141212]', className)}>
      {item.thumb ? (
        <>
          <img src={item.thumb} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover scale-125 blur-2xl opacity-40" />
          <img src={item.thumb} alt="" loading="lazy" className={cn('relative w-full h-full object-contain', zoom && 'transition-transform duration-300 group-hover:scale-[1.03]')} />
        </>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-[radial-gradient(circle_at_50%_40%,rgba(255,255,255,0.05),transparent_70%)]">
          <Fallback className={cn(icon, 'text-white/20')} strokeWidth={1.6} />
        </div>
      )}
    </div>
  );
}

// --- grid --------------------------------------------------------------------------

const CARD_GRID = 'grid grid-cols-1 min-[520px]:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-x-4 gap-y-6';
const CHIP = 'inline-flex items-center gap-1.5 h-5 px-1.5 rounded-[5px] text-[10.5px] font-semibold bg-black/70 text-white/90 backdrop-blur-md tabular-nums';

function Card({ item, duplicate, remove }) {
  const tag = item.status ? (
    <span className={CHIP}>
      <span className={cn('w-1.5 h-1.5 rounded-full', item.status.dot)} />
      {item.status.label}
    </span>
  ) : item.aspect ? (
    <span className={CHIP}>{item.aspect}</span>
  ) : null;

  return (
    <div className="group min-w-0">
      <Link href={item.href} className="block rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-brand/60" tabIndex={-1}>
        <div className="relative aspect-video rounded-xl overflow-hidden ring-1 ring-white/[0.07] group-hover:ring-white/[0.18] transition-shadow">
          <Thumb item={item} className="w-full h-full" zoom />
          {tag && <div className="absolute top-2 left-2">{tag}</div>}
          {item.length && <span className={cn(CHIP, 'absolute bottom-2 right-2')}>{item.length}</span>}
        </div>
      </Link>
      <div className="mt-2.5 flex items-start gap-2">
        <Link href={item.href} className="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-brand/60">
          <div className="text-[14px] font-medium text-white/90 group-hover:text-white truncate">{item.title}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-white/45 min-w-0">
            <span className="truncate">
              {item.shared ? `Shared by ${item.shared.owner}` : KIND[item.kind].label} · Edited {ago(item.updated)}
              {item.clips ? ` · ${item.clips}` : ''}
            </span>
            <SyncBadge state={item.sync} className="shrink-0" />
          </div>
        </Link>
        <ItemMenu item={item} duplicate={duplicate} remove={remove} className="-mr-1" />
      </div>
    </div>
  );
}

// --- list --------------------------------------------------------------------------

function Row({ item, duplicate, remove }) {
  const { label, icon: KindIcon } = KIND[item.kind];
  return (
    <li className="group flex items-center gap-4 px-2 py-2 rounded-lg hover:bg-white/[0.04] transition-colors">
      <Link href={item.href} className="flex items-center gap-3.5 flex-1 min-w-0 outline-none focus-visible:ring-2 focus-visible:ring-brand/60 rounded-md">
        <Thumb item={item} className="shrink-0 w-[72px] aspect-video rounded-md ring-1 ring-white/[0.06]" icon="w-4 h-4" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[14px] font-medium text-white/90 group-hover:text-white truncate">{item.title}</span>
            <SyncBadge state={item.sync} className="shrink-0" />
          </div>
          <div className="text-[12px] text-white/45 truncate">{item.shared ? `Shared by ${item.shared.owner} · ` : ''}{item.detail}</div>
        </div>
      </Link>
      <span className="hidden sm:inline-flex items-center gap-1.5 w-24 shrink-0 text-[12.5px] text-white/55">
        <KindIcon className="w-3.5 h-3.5 text-white/40" />
        {label}
      </span>
      <div className="hidden sm:block w-24 shrink-0 text-[12.5px]">
        {item.status ? (
          <span className={cn('inline-flex items-center gap-1.5', item.status.text)}>
            <span className={cn('w-1.5 h-1.5 rounded-full', item.status.dot)} />
            {item.status.label}
          </span>
        ) : (
          <span className="text-white/25">—</span>
        )}
      </div>
      <div className="hidden md:block w-14 shrink-0 text-right text-[12.5px] text-white/50 tabular-nums">{item.length || '—'}</div>
      <div className="hidden lg:block w-28 shrink-0 text-right text-[12.5px] text-white/45">{ago(item.updated)}</div>
      <ItemMenu item={item} duplicate={duplicate} remove={remove} />
    </li>
  );
}

function ListView({ items, duplicate, remove }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-[#131111] p-1.5">
      <div className="hidden sm:flex items-center gap-4 px-2 pt-1.5 pb-2.5 mb-1 border-b border-white/[0.06] text-[12px] font-medium text-white/40">
        <div className="flex-1 pl-[86px]">Name</div>
        <div className="w-24">Type</div>
        <div className="w-24">Status</div>
        <div className="hidden md:block w-14 text-right">Length</div>
        <div className="hidden lg:block w-28 text-right">Edited</div>
        <div className="w-7" />
      </div>
      <ul className="space-y-px">
        {items.map((item) => (
          <Row key={item.key} item={item} duplicate={duplicate} remove={remove} />
        ))}
      </ul>
    </div>
  );
}

function Skeletons() {
  return (
    <div className={CARD_GRID}>
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i}>
          <div className="aspect-video rounded-xl bg-white/[0.04] animate-pulse" />
          <div className="mt-3 h-3.5 w-3/5 rounded bg-white/[0.05] animate-pulse" />
          <div className="mt-2 h-3 w-2/5 rounded bg-white/[0.04] animate-pulse" />
        </div>
      ))}
    </div>
  );
}

// --- section -------------------------------------------------------------------------

/**
 * All recent work in one place: caption projects and Studio edits together.
 * `query` filters by name; `onCount` hears how many projects there are in all.
 */
export function RecentProjects({ projects, loading, duplicate: duplicateCaption, remove: removeCaption, onUpload, query = '', onCount }) {
  const [view, setView] = useSaved(VIEW_KEY, 'grid', ['grid', 'list']);
  const [sort, setSort] = useSaved(SORT_KEY, 'edited', Object.keys(SORTS));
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
    const sure = item.shared ? await confirmDialog(`It stays in ${item.shared.owner}'s account. To open it again you need a new invite link.`, { title: `Leave "${item.title}"?`, confirmLabel: 'Leave', danger: true }) : await confirmDialog("Its media is removed from this device and from your account, on all your devices. This can't be undone.", {
      title: `Delete "${item.title}"?`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!sure) return;
    await db.deleteProject(item.id);
    setEdits((list) => (list || []).filter((p) => p.id !== item.id));
    deleteRemote(item.id).catch((e) => toast.error(`${item.shared ? 'Removed here, but you are still in the project' : 'Deleted here, but not from your account'}: ${e.message}`));
  };

  // re-reads every card's sync state when a sync starts or ends
  const account = useStudio((s) => s.sync?.state);
  const syncedAt = useStudio((s) => s.sync?.at);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- syncedAt: see above
  const all = useMemo(() => toItems(projects, edits || [], account), [projects, edits, account, syncedAt]);
  const ready = !loading && edits !== null;

  useEffect(() => {
    if (ready) onCount?.(all.length);
  }, [ready, all.length, onCount]);

  const q = query.trim().toLowerCase();
  const items = useMemo(() => {
    const found = q ? all.filter((i) => (i.title || '').toLowerCase().includes(q)) : all;
    return [...found].sort(SORTS[sort].sort);
  }, [all, q, sort]);
  // a search shows every match, not just the first page
  const shown = showAll || q ? items : items.slice(0, SHOWN);

  let body;
  if (!ready) body = <Skeletons />;
  else if (!all.length)
    body = (
      <div className="py-14 px-6 rounded-xl border border-dashed border-white/[0.1] text-center">
        <div className="text-[14px] font-medium text-white/80">No projects yet</div>
        <p className="mt-1 text-[13px] text-white/45">Caption a video or start a blank edit above, and it shows up here.</p>
        <button
          type="button"
          onClick={() => onUpload()}
          className="mt-4 inline-flex items-center h-9 px-4 rounded-lg bg-brand text-white text-[13px] font-semibold hover:brightness-110 transition"
        >
          Upload a video
        </button>
      </div>
    );
  else if (!items.length)
    body = <div className="py-12 rounded-xl border border-dashed border-white/[0.1] text-center text-[13.5px] text-white/45">No projects match “{query.trim()}”</div>;
  else if (view === 'list') body = <ListView items={shown} duplicate={duplicate} remove={remove} />;
  else
    body = (
      <div className={CARD_GRID}>
        {shown.map((item) => (
          <Card key={item.key} item={item} duplicate={duplicate} remove={remove} />
        ))}
      </div>
    );

  return (
    <section className="mt-10" aria-labelledby="recent-heading">
      <div className="flex items-center gap-2 mb-4">
        <h2 id="recent-heading" className="flex items-center gap-2 text-[15px] font-semibold text-white mr-auto">
          Recent
          {ready && all.length > 0 && (
            <span className="inline-flex items-center h-5 px-1.5 rounded-[5px] bg-white/[0.07] text-[11px] font-medium text-white/55 tabular-nums">
              {q ? `${items.length} of ${all.length}` : all.length}
            </span>
          )}
        </h2>
        <OpenProjectFile />
        <SortMenu value={sort} onChange={setSort} />
        <ViewToggle value={view} onChange={setView} />
      </div>

      {body}

      {ready && !q && items.length > SHOWN && (
        <div className="mt-6 flex items-center justify-center gap-2">
          <button type="button" onClick={() => setShowAll((v) => !v)} className={cn(TOOL_BTN, 'h-9 px-4')}>
            {showAll ? 'Show less' : `Show all ${items.length}`}
            <ChevronDown className={cn('w-4 h-4 transition-transform', showAll && 'rotate-180')} />
          </button>
          <Link href="/projects" className="inline-flex items-center h-9 px-3 rounded-lg text-[12.5px] font-medium text-white/50 hover:text-white transition-colors">
            Caption projects & folders
          </Link>
        </div>
      )}
    </section>
  );
}
