'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Orbit, ArrowLeft, AudioLines, ChevronDown, ChevronRight, PanelBottom, PanelLeft, PanelRight, Search, Settings2, Bot, Captions, CheckCircle2, CircleDot, Download, Film, HelpCircle, Keyboard, LayoutTemplate,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, Crosshair,
  Cloud, CloudOff, CloudUpload, Layers3, AlertTriangle, Copy, Loader2, Lock, LockOpen, Maximize2, RotateCcw, Minimize2, Moon, Palette, Redo2, Scissors, SlidersHorizontal, Snowflake, Trash2, Smile, Sparkles, Sun, Type, Undo2, WandSparkles, X, ArrowRightLeft, Rows2, GanttChartSquare,
} from 'lucide-react';
import { useStudio } from '../store';
import { db, mediaIdsOf, scheduleStorageMaintenance } from '../db';
import { CAPTIONS_ID, upgradeCaptions } from '../captions';
import { captionsFromProject, fetchFramityProject } from '../framity';
import { startCaptionSync } from '../captionSync';
import { SYNC_INTERVAL_MS, changedSinceSync, checkRemote, lastSyncedAt, prepareProject, pushIfChanged, pushOnUnload, syncCurrent, takeRemote } from '../sync';
import { syncStorage } from '../storage';
import { CaptionFontFaces } from '@/features/captions/CaptionText';
import { edit, ensureProxies } from '../actions';
import { getPlayer } from '../engine/player';
import { useStudioShortcuts } from '../shortcuts';
import { LANGUAGES, useT } from '../i18n';
import { ContextMenuHost, Resizer, Btn, askConfirm, askText, openMenu, pickFiles } from './ui';
import { unusedMedia } from '../advanced/reduce';
import { CommandPalette, buildCommands } from './CommandPalette';
import { StudioLoading } from './StudioLoading';
import { VISUAL_KINDS, upgradeTracks } from '../model';
import { align, distribute } from '../align';
import { Preview } from './Preview';
import { Timeline, setTimelineDensity, setTrackHeaderWidth } from './Timeline';
import { CompTimeline } from '../advanced/CompTimeline';
import { AudioMeters } from './AudioMeters';
import { Inspector } from './inspector/Inspector';
import { MediaPanel } from './panels/MediaPanel';
import { AudioPanel, EffectsPanel, StickersPanel, TextPanel, TransitionsPanel } from './panels/LibraryPanels';
import { CaptionsPanel } from './panels/CaptionsPanel';
import { MotionPanel } from './panels/MotionPanels';
import { RecordPanel } from './panels/RecordPanel';
import { AiPanel } from './panels/AiPanel';
import { TemplatesPanel } from './panels/TemplatesPanel';
import { BrandPanel } from './panels/BrandPanel';
import { ExportDialog, SaveProjectDialog, ShortcutsDialog, Tour } from './dialogs';
import { SaveReelTemplateDialog } from './SaveReelTemplate';
import { useAuth } from '@/components/AuthProvider';
import { PROJECT_ACCEPT, PROJECT_EXT, importProjectFile } from '../projectFile';
import '../studio.css';
import '../advanced/advanced.css';
import { AnchorAligner } from '../advanced/AnchorAligner';
import '../refresh.css';
import '../ui-kit/tokens.css';
import '../ui-kit/ui-kit.css';
import '../shell/shell.css';
import { DockWorkspace } from '../shell/DockWorkspace';
import { MenuBar } from '../shell/MenuBar';
import { AeToolbar } from '../shell/AeToolbar';
import { TOOL_PANEL } from '../shell/panels';
import { PerfStatus } from './PerfStatus';
import { RenderStatus } from './CacheSettings';
import { isMobileDevice } from '../engine/perf';

const TOOLS = [
  ['media', 'Media', Film],
  ['audio', 'Audio', AudioLines],
  ['text', 'Text', Type],
  ['stickers', 'Stickers', Smile],
  ['effects', 'Effects', Sparkles],
  ['transitions', 'Transitions', ArrowRightLeft],
  ['captions', 'Captions', Captions],
  ['motion', 'Motion', Orbit],
  ['record', 'Record', CircleDot],
  ['ai', 'AI tools', Bot],
  ['templates', 'Templates', LayoutTemplate],
  ['brand', 'Brand', Palette],
];

export function StudioEditor({ id }) {
  const doc = useStudio((s) => s.doc);
  // bumped when another device saved a newer version: opens the project again with it
  const reopen = useStudio((s) => s.reopen || 0);
  const [error, setError] = useState(null);
  const [opening, setOpening] = useState(null); // { label, fraction } while fetching from the account
  const [meta, setMeta] = useState(null); // { name, thumb } of the project being opened
  const theme = useStudio((s) => s.prefs.theme);

  // ?mode=advanced | basic (a reel template opened with "Advanced" or "Edit" on Home): open in
  // that editor, then drop the parameter so a reload keeps whatever the user switches to
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    if (mode !== 'advanced' && mode !== 'basic') return;
    useStudio.getState().setPref('editorMode', mode);
    params.delete('mode');
    const rest = params.toString();
    window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''));
  }, []);

  useEffect(() => {
    let alive = true;
    let conflict = false;
    let media = null;
    setOpening({ label: 'Loading project', fraction: null });
    // the name (and picture) straight away when this device has the project
    db.getProject(id).then((p) => alive && p && setMeta((m) => m || { name: p.name, thumb: p.thumb })).catch(() => {});
    // newer copy from another device, and only the media files this device doesn't have yet
    prepareProject(id, (label, fraction, extra) => {
      if (!alive) return;
      if (extra?.project) setMeta((m) => ({ name: extra.project.name || m?.name, thumb: extra.project.thumb || m?.thumb }));
      setOpening(label === 'Ready' ? { label: 'Opening editor', fraction: 1 } : { label, fraction, detail: extra?.detail, note: extra?.note });
    })
      .then((r) => {
        conflict = !!r.conflict;
        media = r.media || null;
      })
      .catch((e) => console.warn('[studio] sync on open failed', e))
      .then(() => alive && setOpening({ label: 'Opening editor', fraction: 1 }))
      .then(() => db.getProject(id))
      .then(async (p) => {
        if (!alive) return;
        if (!p) return setError('This project was not found on this device or in your account.');
        // older documents may lack newer fields
        p.folders ||= [];
        p.fonts ||= [];
        p.luts ||= [];
        p.markers ||= [];
        const oldClipId = p.subtitleSource?.clipId;
        upgradeCaptions(p);
        upgradeTracks(p);
        // simple subtitles from an uploaded project: re-load its transcript, tied to its video
        if (p.captions.capflowProjectId && !p.captions.mediaId) {
          const clip = p.clips.find((c) => c.id === oldClipId) || p.clips.find((c) => c.kind === 'video');
          try {
            if (clip) p.captions = captionsFromProject(await fetchFramityProject(p.captions.capflowProjectId), clip.mediaId);
          } catch (e) {
            console.warn('[studio] could not reload captions from the server', e);
          }
        }
        if (!alive) return;
        useStudio.getState().load(p);
        useStudio.setState({ sync: { state: conflict ? 'conflict' : lastSyncedAt(id) ? 'synced' : 'idle', at: lastSyncedAt(id), message: conflict ? 'Changed on another device too. Click Sync to choose which version to keep.' : null, progress: null } });
        db.persist();
        ensureProxies();
        const missing = [...(media?.failed || []), ...(media?.unavailable || [])];
        if (missing.length) {
          const names = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` and ${missing.length - 3} more` : '');
          useStudio.getState().notify(
            media.failed.length
              ? `Could not download ${names}. Reopen the project to try again.`
              : `${names} ${missing.length === 1 ? 'is' : 'are'} still uploading from your other device. Sync there, then reopen this project.`,
            'error',
          );
        } else if (media?.downloaded && media.onDevice) {
          useStudio.getState().notify(`Downloaded ${media.downloaded} new file${media.downloaded === 1 ? '' : 's'} from your other device. ${media.onDevice} ${media.onDevice === 1 ? 'was' : 'were'} already here.`);
        }
      })
      .catch((e) => setError(e.message));
    return () => {
      alive = false;
      useStudio.getState().unload();
    };
  }, [id, reopen]);

  if (error) {
    return (
      <div className="studio fixed inset-0 z-30 flex flex-col items-center justify-center gap-3">
        <p>{error}</p>
        <Link href="/dashboard" className="st-btn primary">Back to home</Link>
      </div>
    );
  }
  if (!doc || doc.id !== id) {
    return <StudioLoading theme={theme} name={meta?.name} thumb={meta?.thumb} label={opening?.label || 'Loading project'} progress={opening?.fraction ?? null} detail={opening?.detail} note={opening?.note} />;
  }
  return <Workspace />;
}

function useAutosave() {
  useEffect(() => {
    let timer = 0;
    let lastThumb = 0;
    const flush = () => {
      clearTimeout(timer);
      const s = useStudio.getState();
      if (!s.dirty || !s.doc) return;
      let thumb;
      if (Date.now() - lastThumb > 10000) {
        const c = getPlayer()?.canvas;
        if (c?.width) {
          try {
            const small = document.createElement('canvas');
            const k = 240 / Math.max(c.width, c.height);
            small.width = Math.round(c.width * k);
            small.height = Math.round(c.height * k);
            small.getContext('2d').drawImage(c, 0, 0, small.width, small.height);
            thumb = small.toDataURL('image/jpeg', 0.7);
            lastThumb = Date.now();
          } catch {}
        }
      }
      useStudio.setState({ saving: true });
      return s.save(thumb)
        .catch((e) => s.notify(`Autosave failed: ${e.message}`, 'error'))
        .finally(() => useStudio.setState({ saving: false }));
    };
    const unsub = useStudio.subscribe((st, prev) => {
      if (st.doc !== prev.doc && st.dirty) {
        clearTimeout(timer);
        timer = setTimeout(flush, 800);
      }
    });

    // a save to the server started as the tab was closing (still running if the user stayed)
    let unloading = null;
    const onHide = () => {
      if (document.visibilityState !== 'hidden') return;
      flush();
      // phones often close a tab without beforeunload: this is the last chance to sync
      if (!unloading && unsyncedChanges()) syncCurrent({ auto: true });
    };
    // The browser's own "Changes may not be saved" box can't be styled or reworded, so it is
    // only asked for when the work would really be lost: a reload we started after saving, or
    // a save that already went out with the page, needs no question.
    const ask = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const onUnload = (e) => {
      if (reloadingSaved) return;
      const s = useStudio.getState();
      if (!s.doc) return;
      const toServer = unsyncedChanges();
      if (!s.dirty && !toServer) return;
      if (!toServer) {
        flush();
        return ask(e); // signed out, last edit not on this device yet
      }
      if (unloading) return ask(e);
      clearTimeout(timer);
      const at = s.dirty ? Date.now() : s.savedAt;
      if (s.dirty) s.save(undefined, at).catch(() => {});
      let req = null;
      try {
        req = pushOnUnload({ ...s.doc, updatedAt: at });
      } catch {}
      // saved on this device already, and the server copy is on its way (it outlives the page)
      if (req && !s.dirty) {
        req.catch(() => {});
        return;
      }
      ask(e); // gives the save below time to finish
      setLeaving({ state: 'saving' });
      unloading = (req ? req.then(() => true, () => syncCurrent({ auto: true })) : syncCurrent({ auto: true }))
        .then((ok) => {
          // still here: the user chose to stay
          setLeaving(ok ? { state: 'saved' } : { state: 'failed', message: useStudio.getState().sync?.message });
          setTimeout(() => useStudio.getState().leaving?.exit || setLeaving(null), ok ? 2500 : 6000);
        })
        .finally(() => (unloading = null));
    };
    // F5 / Ctrl+R: the page can step in here, so it shows its own dialog instead of the browser's
    const onKey = (e) => {
      const reload = e.key === 'F5' || ((e.ctrlKey || e.metaKey) && e.code === 'KeyR');
      if (!reload || !unsyncedChanges()) return;
      e.preventDefault();
      saveThenReload();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    window.addEventListener('keydown', onKey, true);
    return () => {
      // leaving the editor inside the app (browser back, a link): save here, then to the account
      const id = useStudio.getState().doc?.id;
      Promise.resolve(flush()).then(() => id && pushIfChanged(id));
      unsub();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);
}

// set just before a reload we start ourselves, once the work is saved: no browser question then
let reloadingSaved = false;
function reloadNow() {
  reloadingSaved = true;
  window.location.reload();
}

/** Reload from the keyboard: save to the account first, with the editor's own dialog. */
async function saveThenReload() {
  if (useStudio.getState().leaving?.state === 'saving') return;
  setLeaving({ state: 'saving', reload: true });
  const ok = await syncCurrent({ auto: true });
  const sync = useStudio.getState().sync;
  if (ok || sync?.state === 'signedOut') return reloadNow();
  setLeaving({ state: 'failed', reload: true, message: sync?.message });
}

const PUSH_AFTER_MS = 20 * 1000;
const CHECK_EVERY_MS = 60 * 1000;

/**
 * Keeps two devices on the same account in step:
 *  - edits go to the account shortly after they stop (not only every 15 minutes), so the other
 *    device sees them and two devices rarely both change the same old version
 *  - coming back to the tab (and once a minute while it is open), a newer version saved on the
 *    other device is loaded, as long as nothing here is unsynced; if both changed, the Sync
 *    button says so straight away instead of at the next save
 */
function useLiveSync() {
  useEffect(() => {
    let pushTimer = 0;
    const unsub = useStudio.subscribe((st, prev) => {
      if (st.savedAt === prev.savedAt || !st.doc || st.sync?.state === 'signedOut') return;
      clearTimeout(pushTimer);
      pushTimer = setTimeout(() => syncCurrent({ auto: true }), PUSH_AFTER_MS);
    });
    // a project opened for the first time (e.g. from a caption project) goes up right away,
    // so the other device opens this one instead of making its own
    const first = setTimeout(() => unsyncedChanges() && syncCurrent({ auto: true }), 3000);

    let checking = false;
    const check = async () => {
      const s = useStudio.getState();
      if (checking || document.visibilityState !== 'visible' || !s.doc || s.dirty || s.saving || s.playing || s.leaving) return;
      if (s.sync?.state === 'signedOut' || s.sync?.state === 'syncing') return;
      checking = true;
      try {
        const id = s.doc.id;
        const result = await checkRemote(id);
        const now = useStudio.getState();
        if (result !== 'newer' || now.doc?.id !== id || now.dirty || now.playing) return;
        now.notify('Updated with the changes from your other device.');
        useStudio.setState((x) => ({ reopen: (x.reopen || 0) + 1 }));
      } finally {
        checking = false;
      }
    };
    const onVisible = () => document.visibilityState === 'visible' && check();
    const interval = setInterval(check, CHECK_EVERY_MS);
    // the project's live feed: another device saved, or an AI assistant (MCP connector) edited it
    let es = null;
    let feedId = null;
    let pending = false;
    const applyAiEdit = async () => {
      const s = useStudio.getState();
      if (!s.doc) return;
      // editing right now: wait for the save; if those edits were not synced yet, Sync asks which to keep
      if (s.dirty || s.saving) {
        pending = true;
        return;
      }
      pending = false;
      const id = s.doc.id;
      try {
        const doc = await takeRemote(id);
        const now = useStudio.getState();
        if (!doc || now.doc?.id !== id) return;
        if (now.dirty) {
          pending = true;
          return;
        }
        now.applyRemote(doc);
        now.notify('Your AI assistant changed this project. Ctrl+Z undoes it.');
      } catch (e) {
        console.warn('[studio] could not take the assistant\'s change', e);
      }
    };
    const parse = (e) => {
      try {
        return JSON.parse(e.data) || {};
      } catch {
        return {};
      }
    };
    const connect = (id) => {
      es?.close();
      es = null;
      feedId = id;
      if (!id || typeof EventSource === 'undefined') return;
      es = new EventSource(`/api/studio/projects/${encodeURIComponent(id)}/events`, { withCredentials: true });
      es.addEventListener('saved', (e) => (parse(e).source === 'mcp' ? applyAiEdit() : check()));
      es.addEventListener('export', (e) => window.dispatchEvent(new CustomEvent('studio:export-request', { detail: parse(e).options || {} })));
      // signed out (401) or offline: EventSource retries by itself; the minute check covers the gap
    };
    connect(useStudio.getState().doc?.id);
    const unsubFeed = useStudio.subscribe((st, prev) => {
      if (st.doc?.id !== feedId) connect(st.doc?.id);
      // an assistant's change waited for a save: take it now
      if (pending && !st.dirty && !st.saving && (prev.dirty || prev.saving)) applyAiEdit();
    });
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', check);
    return () => {
      unsub();
      clearTimeout(pushTimer);
      clearTimeout(first);
      clearInterval(interval);
      unsubFeed();
      es?.close();
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', check);
    };
  }, []);
}

const STORAGE_EVERY_MS = 30 * 1000;

/**
 * Follows the project's Storage folder: files added there arrive in Media, files deleted there
 * leave the project. Looks when the project opens, when the tab comes back, and every 30 s.
 */
function useStorageSync() {
  const docId = useStudio((s) => s.doc?.id);
  useEffect(() => {
    if (!docId) return;
    const look = () => {
      const s = useStudio.getState();
      if (document.visibilityState !== 'visible' || !s.doc || s.playing || s.leaving || s.sync?.state === 'signedOut') return;
      syncStorage();
    };
    const first = setTimeout(look, 1500);
    const interval = setInterval(look, STORAGE_EVERY_MS);
    const onVisible = () => document.visibilityState === 'visible' && look();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', look);
    return () => {
      clearTimeout(first);
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', look);
    };
  }, [docId]);
}

const setLeaving = (leaving) => useStudio.setState({ leaving });

/** Edits the account doesn't have yet (not saved here, or saved here but not synced). */
function unsyncedChanges() {
  const s = useStudio.getState();
  if (!s.doc || s.sync?.state === 'signedOut') return false;
  return s.dirty || changedSinceSync({ id: s.doc.id, updatedAt: s.savedAt });
}

/** The back button: save to the account first, then go home. */
async function leaveEditor(router) {
  const s = useStudio.getState();
  if (s.leaving?.state === 'saving') return;
  if (!unsyncedChanges()) {
    if (s.dirty) await s.save().catch(() => {});
    return router.push('/dashboard');
  }
  setLeaving({ state: 'saving', exit: true });
  const ok = await syncCurrent({ auto: true });
  const sync = useStudio.getState().sync;
  if (ok || sync?.state === 'signedOut') return router.push('/dashboard');
  setLeaving({ state: 'failed', exit: true, message: sync?.message });
}

function LeaveOverlay() {
  const leaving = useStudio((s) => s.leaving);
  const progress = useStudio((s) => s.sync?.progress);
  const message = useStudio((s) => s.sync?.message);
  const router = useRouter();
  if (!leaving) return null;
  const { state, exit, reload } = leaving;
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center" style={{ background: 'rgba(0,0,0,0.45)' }} role="alertdialog" aria-live="polite">
      <div className="st-panel flex flex-col items-center gap-3 px-6 py-5 text-center" style={{ width: 340, maxWidth: 'calc(100vw - 32px)' }}>
        {state === 'saving' && (
          <>
            <CloudUpload className="w-7 h-7" style={{ color: 'var(--s-accent)' }} />
            <p className="text-[14px] font-semibold">{reload ? 'Saving before reload…' : 'Auto-saving to server…'}</p>
            <p className="text-[12px] flex items-center gap-1.5" style={{ color: 'var(--s-dim)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {message && message !== 'Syncing…' ? message : 'Saving your latest changes to your account'}
              {progress > 0 && progress < 1 ? ` · ${Math.round(progress * 100)}%` : ''}
            </p>
          </>
        )}
        {state === 'saved' && (
          <>
            <Cloud className="w-7 h-7" style={{ color: '#22c55e' }} />
            <p className="text-[14px] font-semibold">Saved to server</p>
            <p className="text-[12px]" style={{ color: 'var(--s-dim)' }}>Your changes are in your account. You can close the tab now.</p>
          </>
        )}
        {state === 'failed' && (
          <>
            <CloudOff className="w-7 h-7" style={{ color: '#f59e0b' }} />
            <p className="text-[14px] font-semibold">Couldn’t save to the server</p>
            <p className="text-[12px]" style={{ color: 'var(--s-dim)' }}>{leaving.message || 'The server could not be reached.'} Your changes are still saved on this device.</p>
            <div className="flex gap-2 mt-1">
              <Btn onClick={() => setLeaving(null)}>Stay</Btn>
              {exit && <Btn variant="primary" onClick={() => router.push('/dashboard')}>Leave anyway</Btn>}
              {reload && <Btn variant="primary" onClick={reloadNow}>Reload anyway</Btn>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Phones: the bottom sheet's grip. Drag it up or down to size the sheet; drag it most of the way
 * down (or tap it) to close the sheet.
 */
function SheetGrip({ height, onHeight, onClose, maxH }) {
  const onPointerDown = (e) => {
    const sheet = e.currentTarget.parentElement;
    const startY = e.clientY;
    const startH = sheet.offsetHeight;
    let moved = false;
    let h = startH;
    const move = (ev) => {
      const dy = ev.clientY - startY;
      if (!moved && Math.abs(dy) < 6) return;
      moved = true;
      h = Math.max(120, Math.min(maxH - 60, startH - dy));
      sheet.style.height = `${h}px`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (!moved) return onClose();
      if (h < Math.min(220, startH * 0.55)) {
        sheet.style.height = height ? `${height}px` : '';
        return onClose();
      }
      onHeight(Math.round(h));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  return <div className="st-sheet-grip" role="button" aria-label="Drag to resize, tap to close" onPointerDown={onPointerDown} />;
}

/**
 * Whole-page browser fullscreen (F stays the preview-only fullscreen).
 * On phones it also turns the screen to landscape, where the editor switches to its
 * side-by-side layout (preview left, tools right, timeline along the bottom).
 */
function FullscreenButton() {
  const [on, setOn] = useState(false);
  const [can, setCan] = useState(false);
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    setCan(!!(document.fullscreenEnabled || document.webkitFullscreenEnabled));
    setPhone(isMobileDevice());
    const sync = () => {
      const full = !!(document.fullscreenElement || document.webkitFullscreenElement);
      setOn(full);
      if (!full) try { screen.orientation?.unlock?.(); } catch {}
    };
    sync();
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
    };
  }, []);
  // iPhones have no page fullscreen: the button is still shown on phones, and asks for a turn instead
  if (!can && !phone) return null;
  const toggle = async () => {
    const el = document.documentElement;
    if (document.fullscreenElement || document.webkitFullscreenElement) {
      try { screen.orientation?.unlock?.(); } catch {}
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    if (can) {
      try { await (el.requestFullscreen || el.webkitRequestFullscreen)?.call(el, { navigationUI: 'hide' }); } catch {}
    }
    if (!phone) return;
    // orientation lock only works while fullscreen (Android Chrome); elsewhere ask the user to turn the phone
    let locked = false;
    try { await screen.orientation.lock('landscape'); locked = true; } catch {}
    if (!locked && window.innerHeight > window.innerWidth) useStudio.getState().notify('Turn your phone sideways for the bigger landscape editor.');
  };
  const label = on ? 'Exit full screen' : 'Full screen';
  return (
    <button type="button" className="st-hbtn" title={label} aria-label={label} aria-pressed={on} onClick={toggle}>
      {on ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
    </button>
  );
}

/** 'desktop' (≥1200px), 'tablet' (768–1199px) or 'mobile' (<768px): how the editor lays itself out, plus the window size. */
function useLayoutMode() {
  const read = () => (typeof window === 'undefined' ? { w: 1920, h: 1080 } : { w: window.innerWidth, h: window.innerHeight });
  const [vp, setVp] = useState(read);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVp((cur) => {
        const next = read();
        return next.w === cur.w && next.h === cur.h ? cur : next;
      }));
    };
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  // a phone turned sideways: wide but very short, so it gets its own side-by-side layout
  const landscape = vp.w > vp.h && vp.h < 560 && vp.w < 1200 && isMobileDevice();
  const mode = landscape || vp.w < 768 ? 'mobile' : vp.w < 1200 ? 'tablet' : 'desktop';
  return { mode, landscape, vw: vp.w, vh: vp.h };
}

function Workspace() {
  const t = useT();
  const prefs = useStudio((s) => s.prefs);
  const [tool, setTool] = useState('media');
  const [modal, setModal] = useState(null);
  const [tour, setTour] = useState(!prefs.toured);
  const { mode, landscape, vw, vh } = useLayoutMode();
  // phones: one bottom sheet at a time ('tool' | 'inspector'), instead of side panels
  const [sheet, setSheet] = useState(null);
  // phones in landscape: the right column shows the timeline ('timeline'), a tool ('tool') or the inspector ('inspector')
  const [side, setSide] = useState('timeline');
  // phones: section sizes, dragged while the layout is unlocked (live while dragging, saved on release)
  const [msz, setMsz] = useState({ t: prefs.mTimelineH, w: prefs.landSideW, s: prefs.landSplit });
  const mszRef = useRef(msz);
  mszRef.current = msz;
  const mBase = useRef(0);
  const mTlRef = useRef(null);
  const sideRef = useRef(null);
  const toolsRef = useRef(null);
  // portrait: bottom-sheet height dragged by its grip (null = the built-in size)
  const [sheetH, setSheetH] = useState(null);
  const unlocked = mode === 'mobile' && !!prefs.layoutUnlocked;
  useEffect(() => {
    // "Reset layout" in the settings menu puts the built-in sizes back
    const reset = () => setMsz({ t: null, w: null, s: null });
    window.addEventListener('studio:reset-mobile-layout', reset);
    return () => window.removeEventListener('studio:reset-mobile-layout', reset);
  }, []);
  // phones: the "header" is the empty half screen left of 0:00, which keeps the playhead centred
  // landscape: the right column (tools over timeline) is a bit wider than the preview column
  const clampSide = (w) => Math.round(Math.max(280, Math.min(vw - 200, w)));
  // (minus the 44px tool rail beside it, so the preview keeps the width it always had)
  const defSideW = Math.round(Math.max(300, Math.min(vw * 0.58, 660)) - 44);
  const sideW = clampSide(msz.w ?? defSideW);
  // the timeline's centring width follows the saved width only, so a drag doesn't rebuild the timeline every frame
  const halfW = typeof window === 'undefined' ? 180 : Math.round(((landscape ? clampSide(prefs.landSideW ?? defSideW) : window.innerWidth) - 8) / 2);
  const mTimelineH = msz.t == null ? null : Math.round(Math.max(130, Math.min(vh * 0.72, msz.t)));
  const landSplit = Math.max(0.2, Math.min(0.8, msz.s ?? 0.56));
  const mResize = (key, pref, base, next) => ({
    onStart: () => (mBase.current = base()),
    onDrag: (d) => setMsz((s) => ({ ...s, [key]: next(mBase.current, d) })),
    onEnd: () => S().setPref(pref, mszRef.current[key]),
  });
  // landscape: a panel is open (full height, or over the timeline when split is on)
  const landPanel = side !== 'timeline' || !prefs.showTimeline; // timeline hidden in settings: a panel fills the column
  const landSplitOn = !!prefs.landSplitOn && prefs.showTimeline;
  const landTimeline = prefs.showTimeline && (!landPanel || landSplitOn);
  setTrackHeaderWidth(mode === 'mobile' ? halfW : mode === 'tablet' ? 150 : 190);
  setTimelineDensity(landscape);
  const selection = useStudio((s) => s.selection);
  const clipSelected = selection.some((x) => x !== CAPTIONS_ID);
  const S = useStudio.getState;
  // landscape: picking a clip opens its settings on the right; a sheet left open from portrait closes
  useEffect(() => { if (landscape && clipSelected) setSide('inspector'); }, [landscape, clipSelected]);
  // landscape: something was added from a full-height panel (media, a sticker…): show it landing on the
  // timeline, as CapCut does. Text and the like select their new clip, which opens its settings instead.
  const clipCount = useStudio((s) => s.doc.clips.length);
  const lastCount = useRef(clipCount);
  useEffect(() => {
    const grew = clipCount > lastCount.current;
    lastCount.current = clipCount;
    if (landscape && grew && !prefs.landSplitOn) setSide((v) => (v === 'tool' ? 'timeline' : v));
  }, [clipCount, landscape, prefs.landSplitOn]);
  // landscape: the clip went away (deleted, Escape, tapped empty timeline): back to the timeline
  const hadClip = useRef(false);
  useEffect(() => {
    if (landscape && hadClip.current && !clipSelected) setSide((v) => (v === 'inspector' ? 'timeline' : v));
    hadClip.current = clipSelected;
  }, [landscape, clipSelected]);
  useEffect(() => { if (landscape) setSheet(null); }, [landscape]);
  useAutosave();
  // once per session, when idle: merge duplicate copies of files and clear files nothing uses
  // (anything this project or its undo history refers to is kept)
  useEffect(() => {
    scheduleStorageMaintenance(() => {
      const st = S();
      return [st.doc, ...st.past, ...st.future].filter(Boolean).flatMap(mediaIdsOf);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setLeaving(null), []);
  useEffect(() => startCaptionSync(), []);
  // sync to the account every 15 minutes (only when something changed)
  useEffect(() => {
    const timer = setInterval(() => syncCurrent({ auto: true }), SYNC_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);
  useLiveSync();
  useStorageSync();

  const onFit = useCallback(() => window.dispatchEvent(new Event('studio:fit-timeline')), []);
  const onFullscreen = useCallback(() => window.dispatchEvent(new Event('studio:fullscreen')), []);
  const onHelp = useCallback(() => setModal('shortcuts'), []);
  useStudioShortcuts({ onFullscreen, onHelp, onFit });
  const router = useRouter();
  const isAdmin = useAuth().user?.role === 'admin';
  // desktop: the docking workspace (Premiere / After Effects style) unless the classic layout is chosen
  const pro = !!prefs.newUi && mode === 'desktop' && !landscape;
  // a tool of the old icon rail: in the docking workspace, the panel that holds it now
  const openTool = useCallback((id) => (S().dockActive ? S().showPanel(TOOL_PANEL[id] || 'project') : setTool(id)), []); // eslint-disable-line react-hooks/exhaustive-deps
  const commands = useMemo(() => buildCommands({ setTool: openTool, openModal: setModal, startTour: () => setTour(true), router }), [router, openTool]);
  // Ctrl + Shift + S (and the project menu) save the project as a .framity file
  useEffect(() => {
    const open = () => setModal('saveFile');
    window.addEventListener('studio:save-project-file', open);
    return () => window.removeEventListener('studio:save-project-file', open);
  }, []);
  // an AI assistant asked for an export (MCP request_export): open Export with its choices; the user starts it
  const [exportDefaults, setExportDefaults] = useState(null);
  useEffect(() => {
    const ask = (e) => {
      setExportDefaults(e.detail || {});
      setModal('export');
      useStudio.getState().notify('Your AI assistant asked to export this video. Check the settings and press Export.');
    };
    window.addEventListener('studio:export-request', ask);
    return () => window.removeEventListener('studio:export-request', ask);
  }, []);
  // Ctrl / ⌘ + K opens the command palette from anywhere, even while typing
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') {
        e.preventDefault();
        setModal((m) => (m === 'palette' ? null : 'palette'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  // clicking the open tool again folds the panel away (and any tool brings it back)
  const pickTool = (id) => {
    if (landscape) {
      // the open tool again: back to the timeline
      setSide((cur) => (cur === 'tool' && id === tool ? 'timeline' : 'tool'));
      setTool(id);
      return;
    }
    if (mode === 'mobile') {
      setSheet((cur) => (cur === 'tool' && id === tool ? null : 'tool'));
      setTool(id);
      return;
    }
    if (id === tool && prefs.showLeft) S().setPref('showLeft', false);
    else {
      setTool(id);
      if (!prefs.showLeft) S().setPref('showLeft', true);
    }
  };

  // panel sizes (dragged, then remembered)
  const [sizes, setSizes] = useState({ left: prefs.leftWidth, right: prefs.rightWidth, bottom: prefs.timelineHeight });
  // a workspace was picked: take its panel sizes
  useEffect(() => {
    setSizes({ left: prefs.leftWidth, right: prefs.rightWidth, bottom: prefs.timelineHeight });
  }, [prefs.leftWidth, prefs.rightWidth, prefs.timelineHeight]);
  const sizesRef = useRef(sizes);
  sizesRef.current = sizes;
  const baseRef = useRef(sizes);
  const PREF = { left: 'leftWidth', right: 'rightWidth', bottom: 'timelineHeight' };
  // on smaller screens the remembered sizes are capped so the preview never gets squeezed
  const sideMax = Math.max(240, Math.round(vw * 0.22));
  const leftW = mode === 'tablet' ? Math.min(sizes.left, 340) : Math.min(sizes.left, sideMax);
  const rightW = mode === 'tablet' ? Math.min(sizes.right, 340) : Math.min(sizes.right, sideMax);
  const bottomMax = Math.max(160, Math.min(Math.round(vh * 0.6), 640));
  const bottomH = Math.max(160, Math.min(sizes.bottom, mode === 'tablet' ? 300 : bottomMax));
  const resize = (key, sign, min, max) => ({
    // start from what is on screen, which may be the capped size rather than the remembered one
    onStart: () => (baseRef.current = { ...sizesRef.current, left: leftW, right: rightW, bottom: bottomH }),
    onDrag: (d) => setSizes((s) => ({ ...s, [key]: Math.max(min, Math.min(max, baseRef.current[key] + d * sign)) })),
    onEnd: () => S().setPref(PREF[key], sizesRef.current[key]),
  });

  const panel = {
    media: <MediaPanel />,
    audio: <AudioPanel />,
    text: <TextPanel />,
    stickers: <StickersPanel />,
    effects: <EffectsPanel />,
    transitions: <TransitionsPanel />,
    captions: <CaptionsPanel />,
    motion: <MotionPanel />,
    record: <RecordPanel />,
    ai: <AiPanel openTab={setTool} />,
    templates: <TemplatesPanel />,
    brand: <BrandPanel />,
  }[tool];

  return (
    <div className="studio fixed inset-0 z-30 flex flex-col select-none" data-theme={prefs.theme} data-layout={mode} data-landscape={landscape || undefined} data-short={vh < 800 || undefined} onContextMenu={(e) => e.target.closest('input,textarea') || e.preventDefault()}>
      {pro ? (
        <MenuBar router={router} isAdmin={isAdmin}
          onHome={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
            e.preventDefault();
            leaveEditor(router);
          }}
          onExport={() => setModal('export')} onSaveFile={() => setModal('saveFile')} onSaveTemplate={() => setModal('reelTemplate')}
          onOpenFile={() => openProjectFile(router)} onReduce={reduceProject}
          onShortcuts={() => setModal('shortcuts')} onTour={() => setTour(true)} onPalette={() => setModal('palette')}
          right={<><SyncButton /><ModeSwitch /><FullscreenButton /></>} />
      ) : (
        <Header mobile={mode === 'mobile'} onExport={() => setModal('export')} onSaveFile={() => setModal('saveFile')} onSaveTemplate={() => setModal('reelTemplate')} onShortcuts={() => setModal('shortcuts')} onTour={() => setTour(true)} onPalette={() => setModal('palette')} />
      )}
      {pro && prefs.editorMode === 'advanced' && <AeToolbar />}
      {pro ? (
        <DockWorkspace />
      ) : landscape ? (
        /* phones in landscape: the screen is only ~350px tall, so the right column shows ONE thing at
           full height: the timeline, a tool panel or the clip's settings (like CapCut / LumaFusion).
           The rail on the far right switches between them; "split" puts the timeline back under a panel. */
        <div className="flex-1 min-h-0 flex gap-1 p-1">
          <div className="st-panel flex-1 min-w-0 flex flex-col">
            <Preview />
          </div>
          {unlocked && <Resizer dir="v" {...mResize('w', 'landSideW', () => sideRef.current?.offsetWidth || sideW, (b, d) => clampSide(b - d))} />}
          <div ref={sideRef} className="shrink-0 min-h-0 flex flex-col gap-1" style={{ width: sideW }}>
            {landPanel && (
              <div ref={toolsRef} className="st-panel st-lside flex flex-col min-h-0" style={{ flex: landSplitOn ? `${landSplit} 1 0` : '1 1 auto' }}>
                <div className="st-head">
                  {side === 'inspector' && clipSelected ? (
                    /* one row: the selected clip's actions take the title's place (saves a whole row) */
                    <div className="st-lacts flex-1 min-w-0" aria-label="Clip actions">
                      <button type="button" className="st-lact" title="Done" aria-label="Done" onClick={() => { S().select([]); setSide('timeline'); }}><ChevronDown className="w-4 h-4" /></button>
                      <button type="button" className="st-lact" title="Split" aria-label="Split" onClick={edit.split}><Scissors className="w-4 h-4" /></button>
                      <button type="button" className="st-lact" title="Duplicate" aria-label="Duplicate" onClick={edit.duplicate}><Copy className="w-4 h-4" /></button>
                      <button type="button" className="st-lact" title="Freeze frame" aria-label="Freeze frame" onClick={edit.freezeFrame}><Snowflake className="w-4 h-4" /></button>
                      <button type="button" className="st-lact" title="Extract audio" aria-label="Extract audio" onClick={edit.detachAudio}><AudioLines className="w-4 h-4" /></button>
                      <button type="button" className="st-lact danger" title="Delete" aria-label="Delete" onClick={() => edit.delete()}><Trash2 className="w-4 h-4" /></button>
                    </div>
                  ) : (
                    <span className="flex-1 truncate">{side === 'inspector' ? 'Edit' : t(TOOLS.find((x) => x[0] === tool)[1])}</span>
                  )}
                  {prefs.showTimeline && (
                    <button type="button" className="st-btn ghost icon sm" title={landSplitOn ? 'Full-height panel (hide the timeline)' : 'Split: show the timeline under this panel'} aria-label={landSplitOn ? 'Full-height panel' : 'Show timeline below'} aria-pressed={landSplitOn} onClick={() => S().setPref('landSplitOn', !landSplitOn)}>
                      {landSplitOn ? <Maximize2 className="w-3.5 h-3.5" /> : <Rows2 className="w-3.5 h-3.5" />}
                    </button>
                  )}
                  <button type="button" className="st-btn ghost icon sm" title="Close (back to the timeline)" aria-label="Close panel" onClick={() => setSide('timeline')}>
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                {/* both kept mounted so a panel keeps its scroll and edits while the inspector is open */}
                <div className="flex-1 min-h-0 flex-col" style={{ display: side === 'tool' ? 'flex' : 'none' }}>{panel}</div>
                <div className="flex-1 min-h-0 flex-col" style={{ display: side === 'inspector' ? 'flex' : 'none' }}><Inspector /></div>
              </div>
            )}
            {unlocked && landPanel && landSplitOn && prefs.showTimeline && (
              <Resizer dir="h" {...mResize('s', 'landSplit',
                () => (toolsRef.current?.offsetHeight || 0) / Math.max(1, sideRef.current?.offsetHeight || 1),
                (b, d) => Math.max(0.2, Math.min(0.8, b + d / Math.max(1, sideRef.current?.offsetHeight || 1))))} />
            )}
            {/* kept mounted while a panel covers it, so the timeline keeps its scroll and zoom */}
            <div className="st-panel min-h-[110px] flex-col" style={{ flex: landPanel ? `${1 - landSplit} 1 0` : '1 1 auto', display: landTimeline ? 'flex' : 'none' }}>
              {prefs.editorMode === 'advanced' ? <CompTimeline mobile /> : <Timeline key={`l${halfW}`} mobile />}
            </div>
          </div>
          {/* tool rail on the outer edge, always reachable: Timeline and the clip's settings first, then the tools */}
          <nav className="st-panel st-lrail" role="tablist" aria-label="Tools">
            <button type="button" role="tab" className="st-lrail-btn" aria-selected={side === 'timeline'} onClick={() => { if (!prefs.showTimeline) S().setPref('showTimeline', true); setSide('timeline'); }} title="Timeline" aria-label="Timeline">
              <GanttChartSquare className="w-[18px] h-[18px]" />
            </button>
            <button type="button" role="tab" className="st-lrail-btn" aria-selected={side === 'inspector'} onClick={() => setSide((v) => (v === 'inspector' ? 'timeline' : 'inspector'))} title={clipSelected ? 'Edit the selected clip' : 'Project settings'} aria-label="Edit">
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </button>
            <span className="st-lrail-sep" />
            {TOOLS.map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" className="st-lrail-btn" data-tool={id} aria-selected={side === 'tool' && tool === id} onClick={() => pickTool(id)} title={t(label)} aria-label={t(label)}>
                <Icon className="w-[18px] h-[18px]" />
              </button>
            ))}
          </nav>
        </div>
      ) : mode === 'mobile' ? (
        /* phones: preview on top, timeline under it, tools in a bottom bar, panels as bottom sheets */
        <div className="flex-1 min-h-0 flex flex-col gap-1 p-1">
          <div className="st-panel flex-1 min-h-[150px] flex flex-col">
            <Preview />
          </div>
          {unlocked && prefs.showTimeline && (
            <Resizer dir="h" {...mResize('t', 'mTimelineH', () => mTlRef.current?.offsetHeight || 240, (b, d) => Math.round(Math.max(130, Math.min(vh * 0.72, b - d))))} />
          )}
          <div ref={mTlRef} className="st-panel shrink-0 flex-col" style={{ height: mTimelineH ?? 'clamp(170px, 34vh, 300px)', display: prefs.showTimeline ? 'flex' : 'none' }}>
            {prefs.editorMode === 'advanced' ? <CompTimeline mobile /> : <Timeline key={`m${halfW}`} mobile />}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col p-0.5 gap-0" style={{ background: 'var(--bg-app)' }}>
          <div className="flex-1 min-h-0 flex">
            <nav className="st-panel st-rail w-[66px] shrink-0 mr-0.5" role="tablist" aria-label="Tools" data-tour="rail">
              {TOOLS.map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" aria-selected={tool === id && prefs.showLeft} className="st-rail-btn" data-tool={id} onClick={() => pickTool(id)} title={t(label)}>
                  <span className="st-rail-icon"><Icon className="w-[18px] h-[18px]" strokeWidth={tool === id ? 2.2 : 1.8} /></span>
                  <span className="truncate max-w-full px-0.5">{t(label)}</span>
                </button>
              ))}
            </nav>
            {/* tablets: the panels slide over the preview instead of squeezing it */}
            <div className={`flex-1 min-w-0 flex ${mode === 'tablet' ? 'relative' : ''}`}>
              {/* kept mounted while hidden so panels keep their scroll and edits */}
              <div className={`st-panel shrink-0 flex-col min-h-0 ${mode === 'tablet' ? 'st-drawer left' : ''}`} style={{ width: leftW, display: prefs.showLeft ? 'flex' : 'none' }} data-tour="left">
                <div className="st-head">
                  <span className="flex-1">{t(TOOLS.find((x) => x[0] === tool)[1])}</span>
                  <button type="button" className="st-btn ghost icon sm" title="Hide panel" onClick={() => S().setPref('showLeft', false)}><PanelLeft className="w-3.5 h-3.5" /></button>
                </div>
                <div className="flex-1 min-h-0">{panel}</div>
              </div>
              {prefs.showLeft && mode === 'desktop' && <Resizer dir="v" {...resize('left', 1, 240, Math.min(560, sideMax))} />}
              <div className={`st-panel flex-1 min-w-[260px] flex flex-col `}>
                <Preview />
              </div>
              {prefs.showRight && mode === 'desktop' && <Resizer dir="v" {...resize('right', -1, 260, Math.min(560, sideMax))} />}
              <div className={`st-panel shrink-0 flex-col min-h-0 ${mode === 'tablet' ? 'st-drawer right' : ''}`} style={{ width: rightW, display: prefs.showRight ? 'flex' : 'none' }}>
                {mode === 'tablet' && (
                  <div className="st-head">
                    <span className="flex-1">Inspector</span>
                    <button type="button" className="st-btn ghost icon sm" title="Hide inspector" onClick={() => S().setPref('showRight', false)}><PanelRight className="w-3.5 h-3.5" /></button>
                  </div>
                )}
                <Inspector />
              </div>
            </div>
          </div>
          {prefs.showTimeline && (
            <div>
              <Resizer dir="h" {...resize('bottom', -1, 160, bottomMax)} />
            </div>
          )}
          {/* timeline with the audio meters on its right, as in Premiere / Resolve */}
          <div className="shrink-0 gap-0.5" style={{ height: bottomH, display: prefs.showTimeline ? 'flex' : 'none' }}>
            <div className="st-panel flex-1 min-w-0 flex flex-col">
              {prefs.editorMode === 'advanced' ? <CompTimeline /> : <Timeline key={mode} />}
            </div>
            {mode === 'desktop' && (
              <div className="st-panel shrink-0 flex flex-col" style={{ width: 72 }}>
                <AudioMeters />
              </div>
            )}
          </div>
        </div>
      )}
      {mode === 'mobile' && !landscape && (
        <>
          {/* bottom tool bar */}
          {clipSelected ? (
            /* a clip is selected: its actions, as in CapCut */
            <nav className="st-mbar" aria-label="Clip actions">
              <button type="button" className="st-mbar-btn st-mbar-done" onClick={() => S().select([])}>
                <ChevronDown className="w-5 h-5" /><span>Done</span>
              </button>
              <span className="st-mbar-sep" />
              <button type="button" className="st-mbar-btn" aria-selected={sheet === 'inspector'} onClick={() => setSheet((c) => (c === 'inspector' ? null : 'inspector'))}>
                <SlidersHorizontal className="w-5 h-5" /><span>Edit</span>
              </button>
              <button type="button" className="st-mbar-btn" onClick={edit.split}><Scissors className="w-5 h-5" /><span>Split</span></button>
              <button type="button" className="st-mbar-btn" onClick={edit.duplicate}><Copy className="w-5 h-5" /><span>Duplicate</span></button>
              <button type="button" className="st-mbar-btn" onClick={edit.freezeFrame}><Snowflake className="w-5 h-5" /><span>Freeze</span></button>
              <button type="button" className="st-mbar-btn" onClick={edit.detachAudio}><AudioLines className="w-5 h-5" /><span>Extract audio</span></button>
              <button type="button" className="st-mbar-btn danger" onClick={() => edit.delete()}><Trash2 className="w-5 h-5" /><span>Delete</span></button>
            </nav>
          ) : (
            <nav className="st-mbar" role="tablist" aria-label="Tools">
              {TOOLS.map(([id, label, Icon]) => (
                <button key={id} type="button" role="tab" className="st-mbar-btn" data-tool={id} aria-selected={sheet === 'tool' && tool === id} onClick={() => pickTool(id)}>
                  <span className="st-mbar-icon"><Icon className="w-5 h-5" /></span><span>{t(label)}</span>
                </button>
              ))}
            </nav>
          )}
          {sheet && (
            <>
              <div className="st-sheet-scrim" onClick={() => setSheet(null)} />
              <div className="st-sheet" role="dialog" aria-label={sheet === 'inspector' ? 'Inspector' : t(TOOLS.find((x) => x[0] === tool)[1])} style={sheetH ? { height: sheetH } : undefined}>
                <SheetProgress />
                <SheetGrip height={sheetH} onHeight={setSheetH} onClose={() => setSheet(null)} maxH={vh} />
                <div className="st-head">
                  <span className="flex-1">{sheet === 'inspector' ? 'Edit' : t(TOOLS.find((x) => x[0] === tool)[1])}</span>
                  <button type="button" className="st-btn ghost icon" title="Close" onClick={() => setSheet(null)}><X className="w-4 h-4" /></button>
                </div>
                <div className="flex-1 min-h-0 flex flex-col">{sheet === 'inspector' ? <Inspector /> : panel}</div>
              </div>
            </>
          )}
        </>
      )}
      <StatusBar />
      <Toast />
      <AnchorAligner />
      <LeaveOverlay />
      <ContextMenuHost />
      <CaptionFontFaces />
      {modal === 'export' && <ExportDialog defaults={exportDefaults} onClose={() => (setModal(null), setExportDefaults(null))} />}
      {modal === 'saveFile' && <SaveProjectDialog onClose={() => setModal(null)} />}
      {modal === 'reelTemplate' && <SaveReelTemplateDialog onClose={() => setModal(null)} />}
      {modal === 'shortcuts' && <ShortcutsDialog onClose={() => setModal(null)} />}
      {modal === 'palette' && <CommandPalette commands={commands} onClose={() => setModal(null)} />}
      {tour && mode !== 'mobile' && !pro && <Tour onDone={() => {
        setTour(false);
        S().setPref('toured', true);
      }} />}
    </div>
  );
}

/** Open a .framity file as a new project and switch to it (this one is saved on the way out). */
async function openProjectFile(router) {
  const [file] = await pickFiles({ accept: PROJECT_ACCEPT, multiple: false });
  if (!file) return;
  const s = useStudio.getState();
  const task = `open_${Date.now()}`;
  s.addTask({ id: task, label: `Opening ${file.name}`, progress: 0 });
  try {
    const { id, missing } = await importProjectFile(file, (label, progress) => s.updateTask(task, { progress, detail: label }));
    if (missing.length) s.notify(`Opened. ${missing.length} file${missing.length === 1 ? ' was' : 's were'} not in the project file and need adding again.`, 'error');
    router.push(`/studio/${id}`);
  } catch (e) {
    s.notify(e.message, 'error');
  } finally {
    s.removeTask(task);
  }
}

/**
 * Workspaces (After Effects): saved panel layouts. Built-in ones for editing, animation, effects,
 * 3D / tracking and a minimal view; the user's own are kept in prefs.workspaces.
 */
const WORKSPACE_KEYS = ['editorMode', 'showLeft', 'showRight', 'showTimeline', 'leftWidth', 'rightWidth', 'timelineHeight'];
const vh = () => (typeof window === 'undefined' ? 900 : window.innerHeight);
const WORKSPACES = [
  ['Editing', () => ({ editorMode: 'basic', showLeft: true, showRight: true, showTimeline: true, leftWidth: 320, rightWidth: 320, timelineHeight: Math.round(vh() * 0.32) })],
  ['Animation', () => ({ editorMode: 'advanced', showLeft: false, showRight: true, showTimeline: true, rightWidth: 320, timelineHeight: Math.round(vh() * 0.48) })],
  ['Effects', () => ({ editorMode: 'advanced', showLeft: true, showRight: true, showTimeline: true, leftWidth: 300, rightWidth: 380, timelineHeight: Math.round(vh() * 0.34) })],
  ['3D & Tracking', () => ({ editorMode: 'advanced', showLeft: false, showRight: true, showTimeline: true, rightWidth: 340, timelineHeight: Math.round(vh() * 0.3) })],
  ['Minimal', () => ({ showLeft: false, showRight: false, showTimeline: true, timelineHeight: Math.round(vh() * 0.26) })],
];
function applyWorkspace(values) {
  const s = useStudio.getState();
  for (const [k, v] of Object.entries(values)) if (WORKSPACE_KEYS.includes(k) && v != null) s.setPref(k, v);
}
function workspaceItems() {
  const s = useStudio.getState();
  const mine = s.prefs.workspaces || [];
  return [
    ...WORKSPACES.map(([name, make]) => ({ label: name, onClick: () => applyWorkspace(make()) })),
    mine.length > 0 && '-',
    ...mine.map((w) => ({ label: w.name, items: [{ label: 'Use', onClick: () => applyWorkspace(w.values) }, { label: 'Delete', danger: true, onClick: () => s.setPref('workspaces', mine.filter((x) => x.name !== w.name)) }] })),
    '-',
    { label: 'Save current layout as a workspace…', onClick: async () => {
      const name = await askText({ title: 'Save workspace', label: 'Name', value: 'My workspace' });
      if (!name) return;
      const values = Object.fromEntries(WORKSPACE_KEYS.map((k) => [k, s.prefs[k]]));
      s.setPref('workspaces', [...mine.filter((w) => w.name !== name), { name, values }]);
    } },
  ].filter(Boolean);
}

/** Remove media nothing in the edit uses (their files are cleaned up with the storage clean-up). */
async function reduceProject() {
  const s = useStudio.getState();
  const gone = unusedMedia(s.doc, s.prefs.mogrts || []);
  if (!gone.length) return s.notify('Every media file in this project is used');
  const mb = gone.reduce((n, m) => n + (m.size || 0), 0) / 1048576;
  const ok = await askConfirm({
    title: 'Reduce project',
    message: `Remove ${gone.length} unused media file${gone.length === 1 ? '' : 's'} (${mb.toFixed(1)} MB) from this project? Undo brings them back until you leave the editor.`,
    confirmLabel: 'Remove unused',
    danger: true,
  });
  if (!ok) return;
  const ids = new Set(gone.map((m) => m.id));
  s.commit((d) => (d.media = d.media.filter((m) => !ids.has(m.id))));
  s.notify(`Removed ${gone.length} unused media file${gone.length === 1 ? '' : 's'}`);
}

function Header({ mobile, onExport, onSaveFile, onSaveTemplate, onShortcuts, onTour, onPalette }) {
  const isAdmin = useAuth().user?.role === 'admin';
  const t = useT();
  const name = useStudio((s) => s.doc.name);
  const dirty = useStudio((s) => s.dirty);
  const saving = useStudio((s) => s.saving);
  const canUndo = useStudio((s) => s.past.length > 0);
  const canRedo = useStudio((s) => s.future.length > 0);
  const prefs = useStudio((s) => s.prefs);
  const S = useStudio.getState;
  const toggle = (key) => S().setPref(key, !prefs[key]);
  const router = useRouter();
  const goHome = (e) => {
    // ctrl/⌘-click opens home in a new tab: nothing to wait for here
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    leaveEditor(router);
  };

  const projectMenu = (e) =>
    openMenu(e, [
      { label: `Save project to device (${PROJECT_EXT})…`, shortcut: 'Ctrl+Shift+S', onClick: onSaveFile },
      { label: 'Open project file…', onClick: () => openProjectFile(router) },
      { label: 'Reduce project (remove unused media)…', onClick: reduceProject },
      // admins make the reel templates users start from (Admin → Reel templates publishes them)
      ...(isAdmin ? ['-', { label: S().doc?.templateSource?.id ? 'Update reel template…' : 'Save as reel template…', onClick: onSaveTemplate }] : []),
      '-',
      { label: 'Export video…', onClick: onExport },
    ]);
  const settingsMenu = (e) =>
    openMenu(e, [
      ...LANGUAGES.map(([v, l]) => ({ label: `${prefs.lang === v ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('lang', v) })),
      '-',
      { label: prefs.theme === 'dark' ? `${t('Light')} theme` : `${t('Dark')} theme`, onClick: () => S().setPref('theme', prefs.theme === 'dark' ? 'light' : 'dark') },
      { label: t('Keyboard shortcuts'), shortcut: '?', onClick: onShortcuts },
      { label: t('Tour'), onClick: onTour },
      '-',
      { label: 'Workspace', items: workspaceItems() },
      { label: 'Pro layout (docking panels)', onClick: () => S().setPref('newUi', true) },
    ]);
  // phones: put the built-in section sizes back
  const resetLayout = () => {
    for (const k of ['mTimelineH', 'landSideW', 'landSplit']) S().setPref(k, null);
    window.dispatchEvent(new Event('studio:reset-mobile-layout'));
  };
  const toggleLayoutLock = () => {
    const next = !prefs.layoutUnlocked;
    S().setPref('layoutUnlocked', next);
    S().notify(next ? 'Layout unlocked: drag the blue bars to resize. Tap the lock when you are done.' : 'Layout locked.');
  };

  return (
    <header className="st-header h-12 shrink-0 grid items-center gap-4 px-3" style={{ gridTemplateColumns: '1fr auto 1fr' }}>
      {/* left: where am I */}
      <div className="flex items-center gap-2 min-w-0">
        <Link href="/dashboard" onClick={goHome} className="st-hbtn" title="Back to home"><ArrowLeft className="w-4 h-4" /></Link>
        <span className="st-hsep" />
        <div className="flex items-center gap-1 min-w-0">
          <Link href="/dashboard" onClick={goHome} className="hidden lg:inline text-[12px] shrink-0 transition-colors hover:text-[var(--s-text)]" style={{ color: 'var(--s-faint)' }}>Home</Link>
          <ChevronRight className="hidden lg:block w-3.5 h-3.5 shrink-0" style={{ color: 'var(--s-faint)', opacity: 0.6 }} />
          <input className="st-hname" size={Math.max(6, Math.min(26, name.length + 1))} value={name} onChange={(e) => S().commit((d) => (d.name = e.target.value), 'name')} aria-label={t('Project name')} title="Rename project" />
          <button type="button" className="st-hbtn !w-6 !h-7" title="Project: save to device, open a project file" aria-label="Project menu" onClick={projectMenu}><ChevronDown className="w-3.5 h-3.5" /></button>
        </div>
        <span className="st-hsave shrink-0" data-state={saving ? 'saving' : dirty ? 'dirty' : 'saved'} title={saving ? t('Saving…') : dirty ? t('Unsaved changes') : 'Saved on this device'}>
          {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : dirty ? <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'currentColor' }} /> : <CheckCircle2 className="w-3 h-3" />}
          <span className="hidden xl:inline">{saving ? t('Saving…') : dirty ? t('Unsaved') : t('Saved')}</span>
        </span>
      </div>

      {/* centre: find anything + one toolbar for canvas, history and layout */}
      <div className="flex items-center gap-2">
        <ModeSwitch compact={mobile} />
        <button type="button" onClick={onPalette} className="st-hsearch w-[240px] xl:w-[320px]" title="Search every tool and action (Ctrl+K)">
          <Search className="w-3.5 h-3.5 shrink-0" />
          <span className="flex-1 text-left truncate">Search tools &amp; actions…</span>
          <kbd className="st-hkbd">Ctrl K</kbd>
        </button>
        <div className="st-htools" role="toolbar" aria-label="History and layout">
          <button type="button" className="st-htool" title={`${t('Undo')} (Ctrl+Z)`} aria-label={t('Undo')} disabled={!canUndo} onClick={edit.undo}><Undo2 className="w-4 h-4" /></button>
          <button type="button" className="st-htool" title={`${t('Redo')} (Ctrl+Y)`} aria-label={t('Redo')} disabled={!canRedo} onClick={edit.redo}><Redo2 className="w-4 h-4" /></button>
          <span className="st-hsep st-hide-sm" />
          <div className="flex items-center gap-0.5 st-hide-sm" role="group" aria-label="Layout">
            <LayoutToggle on={prefs.showLeft} onClick={() => toggle('showLeft')} title="Media & tools panel"><PanelLeft className="w-3.5 h-3.5" /></LayoutToggle>
            <LayoutToggle on={prefs.showTimeline} onClick={() => toggle('showTimeline')} title="Timeline"><PanelBottom className="w-3.5 h-3.5" /></LayoutToggle>
            <LayoutToggle on={prefs.showRight} onClick={() => toggle('showRight')} title="Inspector"><PanelRight className="w-3.5 h-3.5" /></LayoutToggle>
          </div>
        </div>
        <AlignBar />
      </div>

      {/* right: cloud sync + settings + export */}
      <div className="flex items-center gap-2 justify-end">
        <SyncButton />
        {mobile && prefs.layoutUnlocked && (
          <button type="button" className="st-hbtn" title="Reset the preview, panel and timeline sizes" aria-label="Reset layout sizes" onClick={resetLayout}>
            <RotateCcw className="w-4 h-4" />
          </button>
        )}
        {mobile && (
          <button type="button" className="st-hbtn" data-on={prefs.layoutUnlocked || undefined} title={prefs.layoutUnlocked ? 'Lock the layout' : 'Unlock the layout to resize the preview, panels and timeline'} aria-label={prefs.layoutUnlocked ? 'Lock layout' : 'Unlock layout'} aria-pressed={!!prefs.layoutUnlocked} onClick={toggleLayoutLock}>
            {prefs.layoutUnlocked ? <LockOpen className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
          </button>
        )}
        <FullscreenButton />
        <button type="button" className="st-hbtn" title="Settings: language, theme, shortcuts" aria-label="Settings" onClick={settingsMenu}><Settings2 className="w-4 h-4" /></button>
        <span className="st-hsep st-hide-sm" />
        <Btn variant="primary" onClick={onExport} data-tour="export" className="st-export !h-7 !px-3.5"><Download className="w-4 h-4" /><span className="st-export-label">{t('Export')}</span></Btn>
      </div>
    </header>
  );
}

const ALIGNS = [
  ['left', 'Align left', AlignStartVertical],
  ['hcenter', 'Align centre (horizontal)', AlignCenterVertical],
  ['right', 'Align right', AlignEndVertical],
  ['top', 'Align top', AlignStartHorizontal],
  ['vcenter', 'Align middle (vertical)', AlignCenterHorizontal],
  ['bottom', 'Align bottom', AlignEndHorizontal],
];

/**
 * Align bar: shows in the header while text, stickers, images, video or other visual clips are
 * selected. One clip lines up with the frame; several can line up with the frame or with each other,
 * and three or more can be spaced evenly. Desktop gets the icons, tablets and phones one menu.
 */
function AlignBar() {
  const doc = useStudio((s) => s.doc);
  const selection = useStudio((s) => s.selection);
  const [to, setTo] = useState('frame');
  const visual = selection.filter((id) => {
    const c = doc.clips.find((x) => x.id === id);
    return c && VISUAL_KINDS.includes(c.kind);
  });
  if (!visual.length) return null;
  const many = visual.length > 1;
  const target = many ? to : 'frame';
  const toLabel = target === 'selection' ? 'to each other' : 'to the frame';
  const menu = (e) =>
    openMenu(e, [
      ...ALIGNS.map(([mode, label]) => ({ label: `${label} ${toLabel}`, onClick: () => align(mode, target) })),
      { label: 'Centre in frame', onClick: () => align('center', 'frame') },
      ...(many ? ['-',
        { label: `${to === 'frame' ? '✓  ' : '    '}Align to frame`, onClick: () => setTo('frame') },
        { label: `${to === 'selection' ? '✓  ' : '    '}Align to each other`, onClick: () => setTo('selection') },
      ] : []),
      ...(visual.length > 2 ? ['-',
        { label: 'Distribute horizontally', onClick: () => distribute('h') },
        { label: 'Distribute vertically', onClick: () => distribute('v') },
      ] : []),
    ]);
  return (
    <>
      <div className="st-htools st-align st-align-full" role="toolbar" aria-label="Align">
        {ALIGNS.map(([mode, label, Icon], i) => (
          <span key={mode} className="contents">
            {i === 3 && <span className="st-hsep" />}
            <button type="button" className="st-htool" title={`${label} ${toLabel}`} aria-label={label} onClick={() => align(mode, target)}><Icon className="w-4 h-4" /></button>
          </span>
        ))}
        <span className="st-hsep" />
        <button type="button" className="st-htool" title="Centre in frame" aria-label="Centre in frame" onClick={() => align('center', 'frame')}><Crosshair className="w-4 h-4" /></button>
        {visual.length > 2 && (
          <>
            <span className="st-hsep" />
            <button type="button" className="st-htool" title="Distribute horizontally (equal gaps)" aria-label="Distribute horizontally" onClick={() => distribute('h')}><AlignHorizontalDistributeCenter className="w-4 h-4" /></button>
            <button type="button" className="st-htool" title="Distribute vertically (equal gaps)" aria-label="Distribute vertically" onClick={() => distribute('v')}><AlignVerticalDistributeCenter className="w-4 h-4" /></button>
          </>
        )}
        {many && (
          <>
            <span className="st-hsep" />
            <button type="button" className="st-htool !w-auto px-2 text-[11px] font-semibold" title="What to align to: the frame, or the selected clips' own bounds" onClick={() => setTo(to === 'frame' ? 'selection' : 'frame')}>
              {to === 'frame' ? 'Frame' : 'Selection'}
            </button>
          </>
        )}
      </div>
      <button type="button" className="st-htool st-align st-align-menu" title="Align" aria-label="Align" onClick={menu}>
        <AlignCenterVertical className="w-4 h-4" />
      </button>
    </>
  );
}

/**
 * Basic = the editing timeline (tracks and clips). Advanced = the After Effects style layer
 * timeline: layers, switches, parenting, track mattes, keyframes. Same project, two views.
 */
function ModeSwitch({ compact = false }) {
  const mode = useStudio((s) => s.prefs.editorMode || 'basic');
  const S = useStudio.getState;
  const pick = (m) => {
    if (m === mode) return;
    S().setPref('editorMode', m);
    if (!S().prefs.showTimeline) S().setPref('showTimeline', true);
    if (m === 'basic') S().setCompPath([]);
  };
  return (
    <div className="st-modeswitch" role="group" aria-label="Editor mode" data-compact={compact || undefined}>
      <button type="button" data-mode="basic" aria-pressed={mode === 'basic'} aria-label="Basic editor" onClick={() => pick('basic')} title="Basic: the editing timeline with tracks and clips">
        <Film className="w-3.5 h-3.5" />{!compact && 'Basic'}
      </button>
      <button type="button" data-mode="advanced" aria-pressed={mode === 'advanced'} aria-label="Advanced editor" onClick={() => pick('advanced')} title="Advanced: After Effects style layers, parenting, track mattes and keyframes">
        <Layers3 className="w-3.5 h-3.5" />{!compact && 'Advanced'}
      </button>
    </div>
  );
}

function LayoutToggle({ on, onClick, title, children }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={`${on ? 'Hide' : 'Show'} ${title.toLowerCase()}`}
      onClick={onClick}
      className="st-htool"
    >
      {children}
    </button>
  );
}

function StatusBar() {
  const tasks = useStudio((s) => s.tasks);
  const clips = useStudio((s) => s.doc.clips.length);
  const settings = useStudio((s) => s.doc.settings);
  return (
    // always shown (also on phones): the GPU status lives here
    <div data-busy={tasks.length ? '' : undefined} className="st-status h-7 shrink-0 flex items-center gap-3 px-3 text-[11px] border-t" style={{ borderColor: 'var(--s-line)', background: 'var(--s-panel)', color: 'var(--s-dim)' }}>
      <span className="shrink-0">{settings.aspect} · {settings.resolution} · {settings.fps} fps · {clips} clips</span>
      <PerfStatus />
      <RenderStatus />
      {/* running jobs (import, proxies, analysis…): they shrink to fit, phones show the first one + a count */}
      <div className="st-tasks flex-1 min-w-0 flex items-center justify-end gap-3 overflow-hidden">
        {tasks.map((task) => (
          <span key={task.id} className="st-task flex items-center gap-1.5 min-w-0" title={task.detail ? `${task.label} · ${task.detail}` : task.label}>
            <Loader2 className="w-3 h-3 shrink-0 animate-spin" />
            <span className="truncate min-w-0 max-w-[260px]">{task.label}</span>
            <span className="st-task-bar w-20 h-1.5 shrink-0 rounded-full overflow-hidden" style={{ background: 'var(--s-raised)' }}>
              <span className="block h-full" style={{ width: `${Math.round((task.progress || 0) * 100)}%`, background: 'var(--s-accent)' }} />
            </span>
            <span className="tabular-nums w-8 shrink-0">{Math.round((task.progress || 0) * 100)}%</span>
            {task.cancel && <button type="button" className="shrink-0" title="Cancel" aria-label="Cancel" onClick={task.cancel}><X className="w-3 h-3" /></button>}
          </span>
        ))}
        {tasks.length > 1 && <span className="st-task-more shrink-0 tabular-nums" style={{ color: 'var(--s-faint)' }}>+{tasks.length - 1}</span>}
      </div>
    </div>
  );
}

/** The first running job as a thin line on top of a phone's bottom sheet (it hides the status bar). */
function SheetProgress() {
  const task = useStudio((s) => s.tasks[0]);
  if (!task) return null;
  return <span className="st-sheet-progress" title={task.label} style={{ width: `${Math.max(3, Math.round((task.progress || 0) * 100))}%` }} />;
}

function Toast() {
  const toast = useStudio((s) => s.toast);
  if (!toast) return null;
  return <div className={`st-toast ${toast.kind === 'error' ? 'error' : ''}`} role="status">{toast.message}</div>;
}

const ago = (at) => {
  const m = Math.round((Date.now() - at) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(at).toLocaleString();
};

/** Save & sync to the account, with the sync state (it also runs by itself every 15 minutes). */
function SyncButton() {
  const sync = useStudio((s) => s.sync);
  const [, tick] = useState(0);
  // keep "synced 3 min ago" fresh
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, []);
  const busy = sync.state === 'syncing';
  const look = {
    syncing: [Loader2, sync.progress != null ? `${Math.round(sync.progress * 100)}%` : 'Syncing', 'var(--s-dim)', sync.message || 'Syncing…'],
    synced: [Cloud, 'Synced', 'var(--s-ok)', `Synced to your account ${sync.at ? ago(sync.at) : ''}. Click to save & sync now (Ctrl+S). Syncs by itself every 15 minutes.`],
    conflict: [AlertTriangle, 'Sync', '#f59e0b', sync.message],
    error: [CloudOff, 'Retry sync', 'var(--s-danger, #ef4444)', `Sync failed: ${sync.message}. Click to try again.`],
    signedOut: [CloudOff, 'Sign in to sync', 'var(--s-faint)', 'Projects stay on this device until you sign in.'],
    idle: [CloudUpload, 'Sync', 'var(--s-accent)', 'Save & sync this project to your account so it opens on your other devices (Ctrl+S). Syncs by itself every 15 minutes.'],
  }[sync.state] || [CloudUpload, 'Sync', 'var(--s-accent)', ''];
  const [Icon, label, color, title] = look;
  return (
    <button
      type="button"
      className="st-sync shrink-0"
      data-state={sync.state in { syncing: 1, synced: 1, conflict: 1, error: 1, signedOut: 1 } ? sync.state : 'idle'}
      style={{ '--sync-c': color }}
      title={title}
      aria-label={label}
      disabled={busy}
      onClick={() => syncCurrent()}
    >
      <span className="st-sync-icon">
        <Icon className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
      </span>
      <span className="st-sync-label hidden lg:inline">{label}</span>
      {(sync.state === 'idle' || sync.state === 'conflict' || sync.state === 'error') && <span className="st-sync-dot" aria-hidden="true" />}
    </button>
  );
}
