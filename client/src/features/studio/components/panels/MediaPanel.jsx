'use client';

import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp, AudioLines, ChevronDown, Eye, FileAudio, Film, Folder, FolderPlus, HardDrive, Image as ImageIcon, ImagePlay, Layers2, LayoutGrid, LayoutList, Link2, List, Loader2,
  MoreVertical, Play, Plus, RefreshCw, Search, Sparkles, Upload, VolumeX, X,
} from 'lucide-react';
import { MediaPreview } from './MediaPreview';
import { CompRow, CompTile, compItems } from './Compositions';
import { StorageImportDialog } from './StorageImport';
import { LinkImportDialog } from './LinkImport';
import { dismissDownload, retryDownload } from '../../storage';
import { useAuth } from '@/components/AuthProvider';
import { useOpenStudio, useStudio } from '../../store';
import { formatTime, fpsLabel } from '../../model';
import { canReplaceWith } from '../../ops';
import { addMedia, addMediaShapes, cancelProxy, edit, importFiles, queueProxy } from '../../actions';
import { eachClipList } from '@framity/shared/studio/comps';
import { formatBytes, invalidateMedia, wantsProxy } from '../../media';
import { forgetAsset } from '../../engine/assets';
import { useT } from '../../i18n';
import { LABEL_COLORS, MEDIA_MIME } from '../Timeline';
import { InfoTip, askConfirm, askText, openMenu, pickFiles } from '../ui';
import { canInterpret, openFootage } from '../FootageDialog';
import { MEDIA_ACCEPT_3D } from '../../formats';
import { openConvertImport } from '../../convertImport';

/** Storage imports in progress (other projects' media, the user's folders): each file with its percentage. */
function ImportProgress() {
  const all = useStudio((s) => s.tasks);
  const tasks = all.filter((t) => t.kind === 'import');
  if (!tasks.length) return null;
  return tasks.map((task) => {
    const pct = Math.round((task.progress || 0) * 100);
    const items = task.items || [];
    return (
      <div key={task.id} className="st-import" role="status" aria-live="polite">
        <div className="st-import-head">
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span className="truncate flex-1 min-w-0">{task.label}</span>
          <span className="tabular-nums">{pct}%</span>
          {task.cancel && <button type="button" onClick={task.cancel} title="Stop importing" aria-label="Stop importing"><X className="w-3 h-3" /></button>}
        </div>
        <div className="st-import-bar"><span style={{ width: `${pct}%` }} /></div>
        {items.length > 1 && (
          <ul className="st-import-list">
            {items.map((x) => (
              <li key={x.id} data-state={x.state}>
                <span className="truncate flex-1 min-w-0">{x.name}</span>
                <span className="tabular-nums shrink-0">{x.state === 'failed' ? 'Failed' : x.state === 'waiting' ? 'Waiting' : x.state === 'processing' ? 'Processing' : `${Math.round(x.progress * 100)}%`}</span>
              </li>
            ))}
          </ul>
        )}
        {items.length === 1 && items[0].state === 'processing' && <div className="st-import-note">Reading the file…</div>}
      </div>
    );
  });
}

const DOWNLOAD_STEP = { queued: 'Waiting to start', downloading: 'Downloading', joining: 'Joining picture and sound', saving: 'Almost here' };

/** Videos the downloader is bringing into this project, before they are in Media. */
export function Downloads() {
  const t = useT();
  const list = useStudio((s) => s.downloads);
  if (!list.length) return null;
  return (
    <ul className="st-dl">
      {list.map((d) => {
        const bad = d.status === 'failed' || d.status === 'missed';
        const pct = Math.round((d.progress || 0) * 100);
        return (
          <li key={d.id} data-bad={bad || undefined}>
            <span className="st-dl-pic">{d.thumbnail ? <img src={d.thumbnail} alt="" referrerPolicy="no-referrer" draggable={false} /> : <Film className="w-4 h-4" />}</span>
            <span className="st-dl-text">
              <b>{d.title}</b>
              <span role="status">{bad ? t(d.error) : `${t(DOWNLOAD_STEP[d.status] || 'Downloading')}${d.status === 'downloading' ? ` ${pct}%` : ''}`}</span>
              {!bad && <i><span style={{ width: `${Math.max(3, pct)}%` }} /></i>}
              {bad && (
                <span className="st-dl-acts">
                  <button type="button" onClick={() => retryDownload(d)}>{t('Try again')}</button>
                  <button type="button" onClick={() => dismissDownload(d)}>{t('Remove')}</button>
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const ACCEPT = MEDIA_ACCEPT_3D;
const VIEW_KEY = 'capflow:studio:media-view'; // 'grid' | 'small' (icon and name) | 'list' (with details)

const TYPES = [
  ['all', 'All media', LayoutGrid],
  ['video', 'Video', Film],
  ['audio', 'Audio', AudioLines],
  ['image', 'Images', ImageIcon],
  ['gif', 'GIF', ImagePlay],
  ['lottie', 'Lottie animations', Sparkles],
  ['comp', 'Compositions', Layers2],
];
const TYPE_ICON = { video: Film, audio: FileAudio, image: ImageIcon, gif: ImagePlay, lottie: Sparkles };
const TYPE_NAME = { video: 'Video', audio: 'Audio', image: 'Image', gif: 'GIF', lottie: 'Lottie' };

/** A video's light copy: ready / being made / failed / none. Click it to make (or retry) one. */
function ProxyBadge({ m, proxiesOn }) {
  const progress = useStudio((s) => s.optimize[m.id]);
  if (m.type !== 'video') return null;
  const heavy = wantsProxy(m);
  if (progress !== undefined) {
    const waiting = progress === 'wait';
    return (
      <span className="st-proxy-tag" data-state="making" title="Making a light copy so this video plays smoothly. You can keep editing.">
        <span className="st-proxy-dot" aria-hidden />{waiting ? 'Waiting' : `${Math.round(progress * 100)}%`}
      </span>
    );
  }
  if (m.proxy === 'ready') {
    return (
      <span className="st-proxy-tag" data-state={proxiesOn ? 'ready' : 'off'} title={proxiesOn ? 'Optimized: the preview plays a light copy (paused frames and the export use the original)' : 'Optimized, but optimized playback is off (turn it on from Optimized under the preview)'}>
        <span aria-hidden>⚡</span><span className="sr-only">Optimized</span>{!proxiesOn && ' off'}
      </span>
    );
  }
  const failed = m.proxy === 'failed';
  return (
    <button
      type="button"
      className="st-proxy-tag"
      data-state={failed ? 'failed' : heavy ? 'wanted' : 'none'}
      title={failed ? 'This video could not be optimized: click to try again' : heavy ? 'This file is heavy: click to make a light copy that plays smoothly' : 'Plays the original. Click to make a light copy'}
      onClick={(e) => {
        e.stopPropagation();
        queueProxy(m.id);
      }}
      onPointerDown={(e) => e.stopPropagation()}
      draggable={false}
    >
      {failed ? 'Try again' : 'Optimize'}
    </button>
  );
}

/** Over a video's thumbnail while its light copy is made: "Optimizing 43%", a bar, and a stop button. */
function OptimizeOverlay({ id }) {
  const progress = useStudio((s) => s.optimize[id]);
  if (progress === undefined) return null;
  const pct = progress === 'wait' ? 0 : Math.round(progress * 100);
  return (
    <div className="st-opt-over">
      <span>{progress === 'wait' ? 'Waiting to optimize' : `Optimizing ${pct}%`}</span>
      <button type="button" title="Stop optimizing" aria-label="Stop optimizing" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); cancelProxy(id); }}><X className="w-3 h-3" /></button>
      <span className="st-opt-bar" role="progressbar" aria-label="Optimizing" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}><span style={{ width: `${pct}%` }} /></span>
    </div>
  );
}
const SORTS = [['date', 'Date added', 'Date'], ['name', 'Name', 'Name'], ['duration', 'Duration', 'Length'], ['size', 'File size', 'Size']];

const resolution = (m) => (m.width && m.height ? `${m.width}×${m.height}` : null);
const hasTime = (m) => m.duration > 0 && m.type !== 'image';
/** A short line of properties: 1920×1080 · 25 fps · 00:10 */
// where an AI assistant found a file (origin: { url, page, credit, license })
const sourceOf = (m) => [m.origin?.page, m.origin?.url].find((u) => typeof u === 'string' && /^https?:\/\//i.test(u)) || null;
const creditOf = (m) => {
  const about = [m.origin?.credit, m.origin?.license].filter(Boolean).join(', ');
  return about ? `\nCredit: ${about}` : '';
};
const props = (m) => [resolution(m), m.type === 'video' && m.fps ? `${fpsLabel(m.fps)} fps` : null, hasTime(m) ? formatTime(m.duration, 30, false) : null].filter(Boolean);

export function MediaPanel() {
  const t = useT();
  const media = useStudio((s) => s.doc.media);
  const folders = useStudio((s) => s.doc.folders || []);
  // the project itself is the top folder, named as it is named
  const projectName = useStudio((s) => s.doc.name || 'Project');
  const comps = useStudio((s) => s.doc.comps);
  const clips = useStudio((s) => s.doc.clips);
  const proxiesOn = useStudio((s) => !!s.prefs.proxies);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('date');
  const [folder, setFolder] = useState('*');
  const [type, setType] = useState('all');
  const [over, setOver] = useState(false);
  // the item open in the preview window (source monitor)
  const [previewId, setPreviewId] = useState(null);
  const [fromStorage, setFromStorage] = useState(false);
  const [fromLink, setFromLink] = useState(false);
  // Import from link: only for accounts with the Video downloader switched on
  const canDownload = !!useAuth().user?.features?.downloader;
  const clickTimer = useRef(0);
  const [view, setViewState] = useState(() => (typeof window !== 'undefined' && localStorage.getItem(VIEW_KEY)) || 'grid');
  const S = useStudio.getState;

  const setView = (v) => {
    setViewState(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {}
  };

  // how many clips use each item (Premiere's usage count), compositions included
  const usage = useMemo(() => {
    const n = {};
    const lists = new Set();
    eachClipList({ clips, comps }, (list) => {
      if (lists.has(list)) return; // every use of a composition holds the same clips
      lists.add(list);
      for (const c of list) for (const id of [c.mediaId, c.compId]) if (id) n[id] = (n[id] || 0) + 1;
    });
    return n;
  }, [clips, comps]);
  // compositions sit among the media, as in After Effects' Project panel
  const everything = useMemo(() => [...compItems(comps), ...media.filter((m) => m.type !== 'matte')], [comps, media]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = everything.filter((m) => (folder === '*' || (m.folder || '') === folder) && (type === 'all' || m.type === type) && (!q || m.name.toLowerCase().includes(q)));
    const by = { name: (a, b) => a.name.localeCompare(b.name), date: (a, b) => b.createdAt - a.createdAt, duration: (a, b) => (b.duration || 0) - (a.duration || 0), size: (a, b) => b.size - a.size }[sort];
    return out.sort(by);
  }, [everything, query, sort, folder, type]);

  const totalSize = useMemo(() => list.reduce((n, m) => n + (m.size || 0), 0), [list]);
  const countOf = (k) => (k === 'all' ? everything.length : everything.filter((m) => m.type === k).length);

  const doImport = async (files) => {
    if (files.length) await importFiles(files, folder === '*' ? '' : folder);
  };
  const pickImport = async () => doImport(await pickFiles({ accept: ACCEPT }));
  const pickConvert = async () => openConvertImport(await pickFiles({ accept: ACCEPT }), folder === '*' ? '' : folder);
  const importMenu = (e) => openMenu(e, [
    { label: t('Import'), icon: Upload, hint: t('Adds your files as they are'), onClick: pickImport },
    { label: t('Convert and import'), icon: RefreshCw, hint: t('Changes format, size or quality first. Only the converted file is kept in the project'), onClick: pickConvert },
  ]);
  const newFolder = async () => {
    const name = await askText({
      title: 'New folder',
      label: 'Folder name',
      placeholder: 'e.g. B-roll, Music, Interviews',
      confirmLabel: 'Create folder',
      validate: (v) => (folders.includes(v) ? 'A folder with that name already exists' : null),
    });
    if (name) {
      S().commit((d) => (d.folders = [...(d.folders || []), name]));
      setFolder(name);
    }
  };

  const [, typeLabel, TypeIcon] = TYPES.find(([k]) => k === type) || TYPES[0];
  const typeMenu = (e) => openMenu(e, TYPES.map(([k, label]) => ({ label: `${type === k ? '✓  ' : '    '}${label}  (${countOf(k)})`, onClick: () => setType(k) })));
  const sortMenu = (e) => openMenu(e, SORTS.map(([v, l]) => ({ label: `${sort === v ? '✓  ' : '    '}${l}`, onClick: () => setSort(v) })));
  const folderMenu = (e) => openMenu(e, [
    { label: `${folder === '*' ? '✓  ' : '    '}${projectName} (everything)`, onClick: () => setFolder('*') },
    { label: `${folder === '' ? '✓  ' : '    '}${projectName} / not in a folder`, onClick: () => setFolder('') },
    ...(folders.length ? ['-'] : []),
    ...folders.map((f) => ({ label: `${folder === f ? '✓  ' : '    '}${f}`, onClick: () => setFolder(f) })),
    '-',
    { label: 'New folder…', onClick: newFolder },
  ]);

  const openInSource = (m) => {
    S().setSourceMedia(m.id);
    S().showPanel('source');
  };

  // the one selected clip, when this media can stand in for it
  const replaceTarget = (m) => {
    const st = useOpenStudio.getState();
    if (st.selection.length !== 1) return null;
    const c = st.doc.clips.find((x) => x.id === st.selection[0]);
    return c && canReplaceWith(c, m) ? c : null;
  };
  const itemMenu = (e, m) =>
    openMenu(e, [
      { label: 'Preview', onClick: () => setPreviewId(m.id) },
      S().dockActive && { label: 'Open in Source monitor', onClick: () => openInSource(m) },
      { label: t('Add to timeline'), onClick: () => addMedia(m) },
      m.type === 'image' && (m.svg || m.mime === 'image/png') && { label: m.svg ? 'Add as shape layers…' : 'Add as shape layers (choose its SVG file)…', onClick: () => addMediaShapes(m) },
      canInterpret(m) && { label: 'Interpret footage…', onClick: () => openFootage(m.id) },
      replaceTarget(m) && { label: 'Replace selected clip', shortcut: 'Alt+drag', onClick: () => edit.replaceMedia(m.id) },
      { label: t('Rename'), onClick: async () => {
        const name = await askText({ title: 'Rename media', label: 'Name', value: m.name, confirmLabel: 'Rename' });
        if (name) S().commit((d) => (d.media.find((x) => x.id === m.id).name = name));
      } },
      m.type === 'video' && (S().optimize[m.id] !== undefined
        ? { label: 'Stop optimizing', onClick: () => cancelProxy(m.id) }
        : { label: m.proxy === 'ready' ? 'Optimize again' : t('Optimize for smooth playback'), onClick: () => queueProxy(m.id, true) }),
      m.type === 'video' && { label: 'Optimize all videos', onClick: () => S().doc.media.forEach((x) => x.type === 'video' && x.proxy !== 'ready' && queueProxy(x.id)) },
      sourceOf(m) && { label: 'Open the page it came from', onClick: () => window.open(sourceOf(m), '_blank', 'noopener,noreferrer') },
      { label: 'Label colour', swatches: LABEL_COLORS, value: m.label ?? null, onPick: (c) => S().commit((d) => (d.media.find((x) => x.id === m.id).label = c)) },
      '-',
      { label: 'Move to: (no folder)', onClick: () => S().commit((d) => (d.media.find((x) => x.id === m.id).folder = '')) },
      ...folders.map((f) => ({ label: `Move to: ${f}`, onClick: () => S().commit((d) => (d.media.find((x) => x.id === m.id).folder = f)) })),
      '-',
      { label: t('Delete'), onClick: async () => {
        let used = false, hooked = false;
        // a pre-comp's media hook set to it (clip.essentialValues): that use goes back to its own media
        const hookUses = (c) => Object.values(c.essentialValues || {}).some((v) => v?.mediaId === m.id);
        eachClipList(S().doc, (l) => {
          used ||= l.some((c) => c.mediaId === m.id);
          hooked ||= l.some(hookUses);
        });
        if ((used || hooked) && !(await askConfirm({ title: `Delete "${m.name}"?`, message: used ? 'It is used in this project: its clips are deleted too.' : 'A pre-comp’s media hook plays it: that pre-comp goes back to its original media.', confirmLabel: 'Delete', danger: true }))) return;
        S().commit((d) => {
          d.media = d.media.filter((x) => x.id !== m.id);
          eachClipList(d, (l, holder) => {
            if (l.some((c) => c.mediaId === m.id)) holder.clips = l.filter((c) => c.mediaId !== m.id);
            for (const c of holder.clips) {
              if (!hookUses(c)) continue;
              c.essentialValues = Object.fromEntries(Object.entries(c.essentialValues).filter(([, v]) => v?.mediaId !== m.id));
            }
          });
        });
        invalidateMedia(m.id);
        forgetAsset(m.id);
        // the stored file stays until storage maintenance finds nothing uses it, so Undo can
        // bring the media back (and other projects sharing the file keep it)
      } },
    ]);

  const itemProps = (m) => ({
    draggable: true,
    onDragStart: (e) => {
      e.dataTransfer.setData(MEDIA_MIME, m.id);
      e.dataTransfer.effectAllowed = 'copy';
    },
    // click: preview · double-click: add to the timeline (the click waits a moment to tell them apart)
    // docking workspace (Premiere): click loads the Source monitor, double-click brings it forward
    onClick: (e) => {
      if (e.target.closest('button')) return;
      clearTimeout(clickTimer.current);
      if (S().dockActive) return S().setSourceMedia(m.id);
      clickTimer.current = setTimeout(() => setPreviewId(m.id), 240);
    },
    onDoubleClick: () => {
      clearTimeout(clickTimer.current);
      if (S().dockActive) return openInSource(m);
      addMedia(m);
    },
    onContextMenu: (e) => itemMenu(e, m),
    title: `${m.name}\n${[...props(m), formatBytes(m.size)].join(' · ')}${creditOf(m)}\nClick to preview · double-click or drag to the timeline`,
  });
  const previewItem = previewId && media.find((x) => x.id === previewId);
  const PreviewBtn = ({ m }) => (
    <button type="button" className="st-media-play" title="Preview" aria-label={`Preview ${m.name}`} onClick={() => setPreviewId(m.id)}>
      {m.type === 'video' || m.type === 'audio' ? <Play className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
    </button>
  );

  const folderLabel = folder === '*' ? projectName : folder === '' ? `${projectName} / not in a folder` : `${projectName} / ${folder}`;

  return (
    <div
      className="st-media relative flex flex-col h-full min-h-0"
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
        doImport([...e.dataTransfer.files]);
      }}
    >
      {/* toolbar */}
      <div className="st-media-bar">
        {/* line 1: import · search · category */}
        <div className="flex items-center gap-1.5">
          <button type="button" className="st-media-import" onClick={pickImport} title="Import video, audio, images, GIF or Lottie (.json). You can also drop files anywhere on this panel.">
            <Upload className="w-3.5 h-3.5" />{t('Import')}
          </button>
          <button type="button" className="st-media-import st-media-import-more" onClick={importMenu} title={t('Import, or convert first')} aria-label={t('Import, or convert first')} aria-haspopup="menu">
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="st-media-chip !h-[30px] !px-0 w-[30px] justify-center shrink-0" onClick={() => setFromStorage(true)} title="Import from Storage: your folders and other projects' media" aria-label="Import from Storage">
            <HardDrive className="w-3.5 h-3.5" />
          </button>
          {canDownload && (
            <button type="button" className="st-media-chip !h-[30px] !px-0 w-[30px] justify-center shrink-0" onClick={() => setFromLink(true)} title="Import from link: a video from YouTube, Instagram, TikTok and more" aria-label="Import from link">
              <Link2 className="w-3.5 h-3.5" />
            </button>
          )}
          <label className="st-media-search">
            <Search className="w-3.5 h-3.5 shrink-0" />
            <input placeholder={`${t('Search')}…`} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t('Search')} />
            {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X className="w-3 h-3" /></button>}
          </label>
          <button type="button" className="st-media-chip !h-[30px]" data-on={type !== 'all' || undefined} onClick={typeMenu} title={`Show: ${typeLabel}`} aria-label={`Category: ${typeLabel}`}>
            <TypeIcon className="w-3.5 h-3.5" /><ChevronDown className="w-3 h-3 opacity-60" />
          </button>
        </div>

        {/* line 2: folder · sort · view · new folder */}
        <div className="flex items-center gap-1.5">
          <button type="button" className="st-media-chip flex-1 min-w-0" onClick={folderMenu} title={t('Folder')}>
            <Folder className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{folderLabel}</span><ChevronDown className="w-3 h-3 ml-auto shrink-0 opacity-60" />
          </button>
          <button type="button" className="st-media-chip" onClick={sortMenu} title={`${t('Sort')}: ${SORTS.find(([v]) => v === sort)?.[1]}`}>
            <ArrowDownUp className="w-3.5 h-3.5" /><span>{SORTS.find(([v]) => v === sort)?.[2]}</span>
          </button>
          <div className="st-media-types" role="group" aria-label="View">
            <button type="button" aria-pressed={view === 'grid'} title={t('Thumbnails')} aria-label={t('Thumbnails')} onClick={() => setView('grid')}><LayoutGrid className="w-3.5 h-3.5" /></button>
            <button type="button" aria-pressed={view === 'small'} title={t('Small list')} aria-label={t('Small list')} onClick={() => setView('small')}><List className="w-3.5 h-3.5" /></button>
            <button type="button" aria-pressed={view === 'list'} title={t('List with details')} aria-label={t('List with details')} onClick={() => setView('list')}><LayoutList className="w-3.5 h-3.5" /></button>
          </div>
          <button type="button" className="st-media-chip !px-0 w-[28px] justify-center" onClick={edit.newComp} title="New composition" aria-label="New composition">
            <Layers2 className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="st-media-chip !px-0 w-[28px] justify-center" onClick={newFolder} title={t('New folder')} aria-label={t('New folder')}>
            <FolderPlus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* items */}
      <div className="flex-1 min-h-0 st-scroll p-2">
        <Downloads />
        <ImportProgress />
        {list.length === 0 && (
          everything.length ? (
            <p className="st-label text-center mt-8">Nothing matches.</p>
          ) : (
            <button type="button" className="st-media-empty" onClick={pickImport}>
              <span className="st-media-empty-icon"><Upload className="w-5 h-5" /></span>
              <span className="font-semibold text-[13px] inline-flex items-center gap-1" style={{ color: 'var(--s-text)' }}>{t('Import')} media<InfoTip>Video · audio · images · GIF · Lottie (.json)</InfoTip></span>
              <span className="text-[11px]">{t('Drop files here or click to import')}</span>
              <span className="text-[11px] underline underline-offset-2" role="link" onClick={(e) => { e.stopPropagation(); setFromStorage(true); }}>
                or pick from Storage
              </span>
              <span className="text-[11px] underline underline-offset-2" role="link" onClick={(e) => { e.stopPropagation(); pickConvert(); }}>
                {t('or convert files first')}
              </span>
            </button>
          )
        )}

        {view === 'grid' ? (
          <div className="grid grid-cols-2 gap-2">
            {list.map((m) => {
              if (m.comp) return <CompTile key={m.id} item={m} uses={usage[m.id]} />;
              const Icon = TYPE_ICON[m.type] || ImageIcon;
              return (
                <div key={m.id} className="st-media-tile group" {...itemProps(m)}>
                  <div className="st-media-thumb aspect-video">
                    {m.thumb ? <img src={m.thumb} alt="" draggable={false} /> : <Icon className="w-7 h-7 opacity-50" />}
                    {m.type === 'video' && <OptimizeOverlay id={m.id} />}
                    <PreviewBtn m={m} />
                    <span className="st-media-badge left"><Icon className="w-3 h-3" /></span>
                    {usage[m.id] > 0 && <span className="st-media-used" title={`Used ${usage[m.id]}× on the timeline`} />}
                    {hasTime(m) && <span className="st-media-badge right">{formatTime(m.duration, 30, false)}</span>}
                    <div className="st-media-actions">
                      <button type="button" title={t('Add to timeline')} aria-label={t('Add to timeline')} onClick={() => addMedia(m)}><Plus className="w-3.5 h-3.5" /></button>
                      <button type="button" title="More" aria-label="More" onClick={(e) => itemMenu(e, m)}><MoreVertical className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                  <div className="px-2 pt-1.5 pb-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {m.label && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: m.label }} />}
                      <span className="text-[12px] font-medium truncate">{m.name}</span>
                    </div>
                    <div className="st-media-meta truncate">
                      {[resolution(m), m.type === 'video' && m.fps ? `${fpsLabel(m.fps)} fps` : null].filter(Boolean).join(' · ') || formatBytes(m.size)}
                      <ProxyBadge m={m} proxiesOn={proxiesOn} />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : view === 'small' ? (
          <div className="st-media-small">
            {list.map((m) => {
              if (m.comp) return <CompRow key={m.id} item={m} uses={usage[m.id]} small />;
              const Icon = TYPE_ICON[m.type] || ImageIcon;
              return (
                <div key={m.id} className="st-media-row small group" {...itemProps(m)}>
                  <Icon className="st-media-ricon" data-type={m.type} aria-hidden style={m.label ? { color: m.label } : undefined} />
                  <span className="truncate flex-1">{m.name}</span>
                  <div className="st-media-ractions">
                    <button type="button" title={t('Add to timeline')} aria-label={t('Add to timeline')} onClick={() => addMedia(m)}><Plus className="w-3 h-3" /></button>
                    <button type="button" title="More" aria-label="More" onClick={(e) => itemMenu(e, m)}><MoreVertical className="w-3 h-3" /></button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          list.length > 0 && (
            <div className="st-media-list">
              {list.map((m) => {
                if (m.comp) return <CompRow key={m.id} item={m} uses={usage[m.id]} />;
                const Icon = TYPE_ICON[m.type] || ImageIcon;
                return (
                  <div key={m.id} className="st-media-row group" {...itemProps(m)}>
                    <div className="st-media-rthumb">
                      {m.thumb ? <img src={m.thumb} alt="" draggable={false} /> : <Icon className="w-4 h-4 opacity-60" />}
                      <PreviewBtn m={m} />
                      {usage[m.id] > 0 && <span className="st-media-used" title={`Used ${usage[m.id]}× on the timeline`} />}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        {m.label && <span className="w-2 h-2 rounded-full shrink-0" style={{ background: m.label }} />}
                        <span className="text-[12px] font-medium truncate">{m.name}</span>
                        <ProxyBadge m={m} proxiesOn={proxiesOn} />
                      </div>
                      <div className="st-media-props">
                        <span className="inline-flex items-center gap-1"><Icon className="w-3 h-3" />{TYPE_NAME[m.type] || m.type}</span>
                        {resolution(m) && <span>{resolution(m)}</span>}
                        {m.type === 'video' && m.fps ? <span>{fpsLabel(m.fps)} fps</span> : null}
                        {hasTime(m) && <span>{formatTime(m.duration, 30, false)}</span>}
                        {(m.type === 'video' || m.type === 'audio') && (
                          <span className="inline-flex items-center" title={m.hasAudio ? 'Has audio' : 'No audio'}>
                            {m.hasAudio ? <AudioLines className="w-3 h-3" /> : <VolumeX className="w-3 h-3 opacity-60" />}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="st-media-size">{formatBytes(m.size)}</div>
                    <div className="st-media-ractions">
                      <button type="button" title={t('Add to timeline')} aria-label={t('Add to timeline')} onClick={() => addMedia(m)}><Plus className="w-3.5 h-3.5" /></button>
                      <button type="button" title="More" aria-label="More" onClick={(e) => itemMenu(e, m)}><MoreVertical className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        )}
      </div>

      {/* footer */}
      {everything.length > 0 && (
        <div className="st-media-foot">
          <span>{list.length} {list.length === 1 ? 'item' : 'items'}</span>
          <span>{formatBytes(totalSize)}</span>
        </div>
      )}

      {fromLink && <LinkImportDialog onClose={() => setFromLink(false)} />}
      {fromStorage && <StorageImportDialog into={folder === '*' ? '' : folder} onClose={() => setFromStorage(false)} />}

      {previewItem && (
        <MediaPreview media={previewItem} list={list.filter((x) => !x.comp)} onPick={(x) => setPreviewId(x.id)} onClose={() => setPreviewId(null)} />
      )}

      {over && (
        <div className="st-media-dropover">
          <Upload className="w-6 h-6" />
          <span className="font-semibold">Drop to import</span>
          <span className="text-[11px] opacity-80">{folder !== '*' && folder ? `Into “${folder}”` : 'Video · audio · images · GIF · Lottie'}</span>
        </div>
      )}
    </div>
  );
}
