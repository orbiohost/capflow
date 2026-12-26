import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { create } from 'zustand';
import { db } from './db';
import { compactTrack, timelineEnd } from './model';
import { perfProfile } from './engine/perf';
import { partialDraft, shareRefs, timingOf } from './docRefs';
import { findClipDeep } from '@framity/shared/studio/ops';
import { carryTime, compAt, compDraft, compDuration, compView, linkComps } from '@framity/shared/studio/comps';

// auto layout (autoLayout.js): moves layers to their places as part of the edit that made it needed
let reflow = null;
export const setReflow = (fn) => (reflow = fn);

const COALESCE_MS = 700;
// undo steps kept in memory: fewer on slow devices (each step can hold a whole document)
let maxHistoryCache = 0;
const maxHistory = () => (maxHistoryCache ||= perfProfile().tier === 'low' ? 60 : 200);

// undo steps that get another person's changes (each is merged: see applyRemote)
const REBASED = 40;

// somebody who may only comment tried to change the project (a drag asks many times a second)
let refusedAt = 0;
function refuse(get) {
  if (Date.now() - refusedAt > 2500) get().notify('You can comment on this project, but not change it.');
  refusedAt = Date.now();
  return undefined;
}

/*
 * Drags can fire many edits per frame. Edits sent with a `frame` key are held until the next
 * animation frame and only the latest one per key is applied; anything that reads or records
 * the document (commit, checkpoint, undo, a plain mutate) applies the held edits first.
 */
let held = [];
let heldRaf = 0;
const raf = (fn) => (typeof requestAnimationFrame !== 'undefined' ? requestAnimationFrame(fn) : setTimeout(fn, 16));
// a slider / handle being dragged: its commits share one undo step however slow the drag is
let gesture = 0;

const readPref = (key, fallback) => {
  if (typeof window === 'undefined') return fallback;
  try {
    const v = localStorage.getItem(`capflow:studio:${key}`);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const writePref = (key, value) => {
  try {
    localStorage.setItem(`capflow:studio:${key}`, JSON.stringify(value));
  } catch {}
};

/**
 * Studio editor state.
 *  doc       the project document (everything undoable lives here)
 *  past/future  full-document snapshots for undo / redo
 * Playback, selection and UI preferences are outside the history.
 */
/** Timeline zoom in pixels per second: from a whole long project down to single frames ~150px wide. */
export const ZOOM_MIN = 4;
export const ZOOM_MAX = 4500;

export const useStudio = create((set, get) => ({
  doc: null,
  past: [],
  future: [],
  lastCommit: null, // { key, at } for coalescing slider drags into one undo step
  dirty: false,
  savedAt: null,
  // cloud sync of this account's projects: state idle | syncing | synced | conflict | error | signedOut
  sync: { state: 'idle', at: null, message: null, progress: null },

  time: 0,
  playing: false,
  zoom: 60, // timeline pixels per second
  // the part of the timeline on screen, in lane pixels (canvases draw only this, so deep zoom stays cheap)
  view: { left: 0, width: 1600 },
  selection: [], // clip ids
  selectedTrackId: null,
  selectedMarkerId: null,
  clipboard: null,
  keyframeClipboard: null,
  colorClipboard: null,
  // background tasks shown in the status bar: { id, label, progress, cancel }
  tasks: [],
  downloads: [], // videos on their way from the downloader into this project (storage.js)
  // videos getting their light copy on this device: media id -> progress 0..1, or 'wait' (in the queue)
  optimize: {},
  toast: null,
  // an interaction on the preview canvas: { type: 'box' | 'brush' | 'pick', clipId, ... }
  canvasTool: null,
  // the viewer's navigation tool (After Effects toolbar): null | 'hand' (drag pans) | 'zoom' (click zooms in, Alt out)
  viewTool: null,
  cropMode: false,
  librarySection: 'text', // the Libraries panel's open page: 'text' | 'stickers' | 'social'
  assistantOn: false, // the Assistant is switched on for this account (StudioEditor sets it)
  multiPick: false, // phones: taps on the timeline add to the selection
  /*
   * The composition open in the editor, in Basic and Advanced mode alike: clip ids of its uses from
   * the project down, or first a library id when it was opened from the Media panel ([] = the project).
   * `time` is then that composition's own time. Everything that edits "the timeline" goes through
   * useOpenStudio (below), so it works on whichever composition is open.
   */
  compPath: [],
  setCompPath: (path) => {
    get().flushEdits();
    const { doc, compPath: from, time, playing } = get();
    const to = doc ? compAt(doc, path).path : path;
    if (to.join('/') === from.join('/')) return;
    if (playing) get().setPlaying(false);
    // going back up selects the clip that was open, so it is clear where you came out
    const up = to.length < from.length && to.every((id, i) => id === from[i]);
    const left = up && compAt(doc, from).chain[to.length + 1]?.clip;
    set({
      compPath: to, time: doc ? carryTime(doc, time, from, to) : 0,
      selection: left ? [left.id] : [], selectedMarkerId: null, activeMask: null, layerView: null, canvasTool: null, cropMode: false, kfPick: null, trackPick: null,
    });
  },
  // the timeline's keyframe diamonds: the picked ones { clipId, times: [clip-local seconds] } or null
  kfPick: null,
  setKfPick: (kfPick) => set({ kfPick }),
  // clips whose keyframe row was turned on / off with the ◆ on the clip: { [clipId]: true | false }
  kfOpen: {},
  setKfOpen: (clipId, on) => set((s) => ({ kfOpen: { ...s.kfOpen, [clipId]: on } })),
  // the Curve window: { clipId, path (composition path), row: row id to show, t: keyframe to pick, n } or null
  curves: null,
  openCurves: (clipId, row = null, t = null, path = null) => set((s) => ({
    curves: { clipId, row, t, path: path ?? s.compPath, n: (s.curves?.n || 0) + 1 },
  })),
  closeCurves: () => set({ curves: null }),
  // the value line drawn over one clip ("Show on clip"): { clipId, prop } or null
  clipLine: null,
  setClipLine: (clipLine) => set({ clipLine }),
  // ask the Inspector to show a tab: { tab, n } (n changes on every request)
  inspectorTabReq: null,
  // a request to show a section (and property) in Effect Controls: { clipId, section, key: row id, t: a keyframe to pick, n }
  ecFocus: null,
  focusEffectControls: (clipId, section, key, t = null) => set((s) => ({ ecFocus: { clipId, section, key, t, n: (s.ecFocus?.n || 0) + 1 } })),
  setInspectorTab: (tab) => set((s) => ({ inspectorTabReq: { tab, n: (s.inspectorTabReq?.n || 0) + 1 } })),
  // the Anchor Point aligner window (Ctrl+Alt+A): { x, y } on screen, or null
  anchorTool: null,
  setAnchorTool: (anchorTool) => set({ anchorTool }),
  // the mask whose path the viewer edits: { clipId, maskId }
  activeMask: null,
  // 3D Camera Tracker points picked in the viewer: { clipId, ids: [point index] }
  trackPick: null,
  setActiveMask: (activeMask) => set({ activeMask }),
  // one layer on its own in the viewer, to paint or mask it (engine/layerView.js): { clipId, effects }
  layerView: null,
  setLayerView: (layerView) => set({ layerView }),
  // the item of a shape's contents picked in the inspector or timeline: { clipId, itemId }
  activeItem: null,
  setActiveItem: (activeItem) => set({ activeItem }),
  // a canvas tool and a viewer tool never run together: picking one puts the other down
  setCanvasTool: (canvasTool) => set(canvasTool ? { canvasTool, viewTool: null } : { canvasTool }),
  setViewTool: (viewTool) => set(viewTool ? { viewTool, canvasTool: null } : { viewTool }),
  setCropMode: (cropMode) => set({ cropMode }),
  // the Basic timeline's active tool (Premiere's Tools panel): 'select' | 'track' | 'ripple' |
  // 'razor' | 'slip' | 'hand' | 'zoom'
  tlTool: 'select',
  toolsShown: 0, // how many Tools strips are on screen
  setTlTool: (tlTool) => set({ tlTool }),
  // the Source monitor (docking layout): the media item it shows, and its In / Out per item
  sourceMediaId: null,
  sourceMarks: {},
  setSourceMedia: (sourceMediaId) => set({ sourceMediaId }),
  setSourceMarks: (id, marks) => set((st) => ({ sourceMarks: { ...st.sourceMarks, [id]: marks } })),
  // true while the docking workspace is on screen (panels then open in it, e.g. the Source monitor)
  dockActive: false,
  // ask the docking workspace to show a panel: { id, at }
  panelReq: null,
  showPanel: (id) => set({ panelReq: { id, at: Date.now() } }),

  // phones: the cut whose + was tapped (the id of the clip after it); the Transitions sheet works on it
  cutPick: null,
  setCutPick: (cutPick) => set({ cutPick }),

  prefs: {
    // playback resolution: 'auto' | 1 | 0.5 | 0.25 (a paused frame always renders in full)
    quality: readPref('quality', 'auto'),
    // paused resolution: 1 (full, from the original files) | 0.5 (lighter on slow devices)
    pausedQuality: readPref('pausedQuality', 1),
    // high quality playback: no device-pixel / tier caps and best scaling while playing
    hqPlayback: readPref('hqPlayback', false),
    safeArea: false,
    pixelInfo: false, // Advanced mode: X/Y and colour readout under the pointer in the viewer
    grid: false,
    alignFolded: readPref('alignFolded', false), // the floating align bar shows as one button
    loop: false,
    snapping: true,
    ripple: false,
    // proxy playback (light copies): 'auto' | true | false. Auto plays every proxy there is and makes
    // them where they help: weak devices, files too heavy for this one, videos that fell behind.
    // (files the browser can't play use their proxy whatever this says)
    proxies: readPref('proxiesV2', 'auto'),
    // preview frame rate while playing: 'auto' (smooth on computers, the project's rate on phones) |
    // 'smooth' (every screen refresh, up to 144 Hz, so 60 fps
    // clips play at 60) | 60 | 'project' (the project's own frame rate, lightest)
    previewFps: readPref('previewFps', 'auto'),
    shortcuts: readPref('shortcuts', {}), // the user's own keys (shell/keymap.js)
    lang: readPref('lang', 'en'),
    theme: readPref('theme', 'dark'),
    // computers: the whole interface drawn at this size (as browser zoom does); 0.9 = denser, like 90%
    uiScale: readPref('uiScale', 0.9),
    leftWidth: readPref('leftWidth', 320),
    rightWidth: readPref('rightWidth', 320),
    // short screens start with a shorter timeline so the preview keeps some room
    timelineHeight: readPref('timelineHeight', typeof window === 'undefined' ? 280 : Math.max(180, Math.min(280, Math.round(window.innerHeight * 0.38)))),
    // phones: section sizes can be dragged only while the layout is unlocked (header lock button),
    // so a swipe never resizes something by accident. null = the built-in size.
    layoutUnlocked: readPref('layoutUnlocked', false),
    mTimelineH: readPref('mTimelineH', null), // portrait: timeline height (px)
    landSideW: readPref('landSideW', null), // landscape: tools + timeline column width (px)
    landSplit: readPref('landSplit', null), // landscape: share of that column the tools panel gets (0..1)
    kfLinked: readPref('kfLinked', true), // keyframes: easing / retiming applies to every property keyed at the same time
    easePresets: readPref('easePresets', []), // keyframes: the user's saved ease curves
    landSplitOn: readPref('landSplitOn', false), // landscape: a panel shares the column with the timeline instead of covering it
    toured: readPref('toured', false),
    showLeft: readPref('showLeft', true),
    showRight: readPref('showRight', true),
    showTimeline: readPref('showTimeline', true),
    // timeline track heights: 'compact' | 'normal' | 'large' (scales every track, as in Resolve)
    trackSize: readPref('trackSize', 'normal'),
    // how the timeline shows time: 'time' (mm:ss:ff) or 'frames' (frame numbers)
    timeUnit: readPref('timeUnit', 'time'),
    // CTI snap: the playhead lands exactly on a frame when you click, scrub, seek or pause
    ctiSnap: readPref('ctiSnap', false),
    // hear the sound under the playhead while it is dragged (computers)
    scrubAudio: readPref('scrubAudio', true),
    // preview monitoring: what you hear while editing (never changes the export)
    // (no control for these in the UI any more: always full volume, never a stuck mute)
    monitorVolume: 1,
    monitorMuted: false,
    // viewer zoom: 'fit' or a scale where 1 = one project pixel per screen pixel
    viewerZoom: 'fit',
    // the viewer backdrop around the frame: 'dark' | 'black' | 'grey' (mid grey for judging colour)
    viewerBg: readPref('viewerBg', 'dark'),
    // viewer: show transparent areas as a checkerboard; show one channel ('rgb' | 'r' | 'g' | 'b' | 'alpha')
    transparencyGrid: false,
    channel: 'rgb',
    // the transition the T key / "Apply default transition" uses (Premiere: Ctrl+D)
    defaultTransition: readPref('defaultTransition', { type: 'dissolve', duration: 0.5 }),
    // 'basic' = the editing timeline (tracks and clips), 'advanced' = the After Effects style layer timeline
    editorMode: readPref('editorMode', 'basic'),
    assistantMode: readPref('assistantMode', 'auto'), // auto, quick or smart
    compOutlineW: readPref('compOutlineW', 560), // Advanced timeline: width of the layer outline
    fxPresets: readPref('fxPresets', []), // Advanced mode: the user's saved effect presets
    mogrts: readPref('mogrts', []), // Motion Graphics templates (compositions with Essential Graphics)
    scripts: readPref('scripts', []), // the user's saved scripts (advanced/scripting.js)
    workspaces: readPref('workspaces', []), // the user's saved panel layouts
    // the docked panel layout per editor mode: { basic: { name, tree }, advanced: { name, tree } }
    dock: readPref('dock', {}),
    // the layout the page bar's Edit page opens, and whether the vertical-video tip was answered
    editWorkspace: readPref('editWorkspace', null),
    verticalTipSeen: readPref('verticalTipSeen', false),
    verticalTipSeenAdvanced: readPref('verticalTipSeenAdvanced', false),
    // Effect Controls: open / closed sections per clip kind ({ video: { motion: true } }), and the
    // mini timeline ('auto' = shown when the panel is wide enough, 'on', 'off')
    ecOpen: readPref('ecOpen', {}),
    ecLanes: readPref('ecLanes', 'off'), // the keyframe timeline in Effect Controls: shown only when asked for
    // the effects library: starred items and the last ones used (keys such as 'effect:glow')
    fxFavs: readPref('fxFavs', []),
    fxRecent: readPref('fxRecent', []),
    fxView: readPref('fxView', 'grid'), // 'grid' (thumbnails) | 'list' (icon and name)
    fxOpen: readPref('fxOpen', { recent: true, Trending: true }), // its open groups
    sfxFavs: readPref('sfxFavs', []), // the sound effects library: starred ones, and its open groups
    sfxOpen: readPref('sfxOpen', { popular: true, product: true }),
    trFavs: readPref('trFavs', []), // transitions: starred ones, the last ones used, and whether a sound comes with them
    trRecent: readPref('trRecent', []),
    trSound: readPref('trSound', false),
    curveBox: readPref('curveBox', null), // the Curve window: { x, y, w, h, mode: 'value' | 'speed' }
    kfShow: readPref('kfShow', 'selected'), // timeline keyframe diamonds: 'off' | 'selected' (the selected clip) | 'all'
    // Advanced mode viewer: which 3D view it shows ({ kind: 'active' | 'front' | 'top' | 'left' | 'right' | 'back' | 'bottom' | 'custom', yaw, pitch, dist })
    view3d: { kind: 'active' },
    viewCount: readPref('viewCount', 1), // 1, 2 or 4 views of a 3D composition; views3d: what the extra ones show
    views3d: readPref('views3d', []),
  },

  setPref: (key, value) => {
    set((s) => ({ prefs: { ...s.prefs, [key]: value } }));
    if (key === 'proxies') writePref('proxiesV2', value);
    else if (['quality', 'pausedQuality', 'hqPlayback', 'previewFps', 'lang', 'theme', 'uiScale', 'leftWidth', 'rightWidth', 'timelineHeight', 'toured', 'showLeft', 'showRight', 'showTimeline', 'defaultTransition', 'timeUnit', 'ctiSnap', 'scrubAudio', 'monitorVolume', 'monitorMuted', 'viewerBg', 'trackSize', 'layoutUnlocked', 'mTimelineH', 'landSideW', 'landSplit', 'landSplitOn', 'kfLinked', 'easePresets', 'editorMode', 'assistantMode', 'compOutlineW', 'fxPresets', 'mogrts', 'scripts', 'workspaces', 'dock', 'editWorkspace', 'verticalTipSeen', 'verticalTipSeenAdvanced', 'ecOpen', 'ecLanes', 'fxFavs', 'fxRecent', 'fxView', 'fxOpen', 'sfxFavs', 'sfxOpen', 'trFavs', 'trRecent', 'trSound', 'kfShow', 'curveBox', 'alignFolded', 'viewCount', 'views3d', 'shortcuts'].includes(key)) writePref(key, value);
  },

  load: (doc) => (held = [], linkComps(doc), set({ doc, past: [], future: [], dirty: false, viewOnly: false, selection: [], time: 0, playing: false, savedAt: doc.updatedAt, compPath: [], curves: null, kfOpen: {} })),
  unload: () => (held = [], set({ doc: null, past: [], future: [], selection: [] })),
  /**
   * Take a version saved elsewhere (an AI assistant through the MCP connector) without reopening
   * the editor: it becomes one undo step, and it is already saved, so nothing is marked unsaved
   * (unsaved: true when it was merged with edits of the user that still have to be saved).
   */
  applyRemote: (doc, { unsaved = false, rebase = null } = {}) => set((s) => ({
    doc: linkComps(doc, s.doc),
    // rebase: another person's change, put into the latest undo steps instead of being one
    past: rebase ? s.past.slice(-REBASED).map((d) => linkComps(rebase(d), d)) : s.doc ? [...s.past.slice(-maxHistory() + 1), s.doc] : s.past,
    future: [],
    dirty: unsaved,
    lastCommit: null,
    savedAt: doc.updatedAt,
    selection: s.selection.filter((id) => doc.clips.some((c) => c.id === id)),
  })),
  /** Auto layout put a document from elsewhere right: no undo step of its own. */
  settleDoc: (draft) => {
    linkComps(draft, get().doc);
    set({ doc: draft, laidOut: draft, dirty: true });
  },
  /** Put a whole other version of the document in place, as one undo step. */
  restore: (doc) => {
    if (get().viewOnly) return void refuse(get);
    linkComps(doc);
    set((s) => ({ doc, past: [...s.past.slice(-maxHistory() + 1), s.doc], future: [], dirty: true, lastCommit: null }));
    get().pruneSelection();
  },

  /**
   * Record the current document for undo (call once at the start of a drag). No copy is needed:
   * edits never change a document in place, they always make a new one.
   */
  checkpoint: () => {
    if (get().viewOnly) return;
    get().flushEdits();
    const { doc, past } = get();
    if (!doc) return;
    set({ past: [...past.slice(-maxHistory() + 1), doc], future: [], lastCommit: null });
  },

  /** Apply edits held for the next frame (see `frame` in mutate / commit) right now. */
  flushEdits: () => {
    if (!held.length) return;
    const list = held;
    held = [];
    for (const h of list) h.run();
  },

  /**
   * Change the document without a new undo step (during drags, after checkpoint()).
   * opts.clips: ids of the only top-level clips `fn` changes; just those are copied (much faster
   * on big projects). opts.frame: a key; edits with it wait for the next animation frame and
   * only the latest per key is applied (the return value is then undefined).
   */
  mutate: (fn, opts) => {
    if (get().viewOnly) return refuse(get);
    if (opts?.frame) return hold(opts.frame, () => get().mutate(fn, { ...opts, frame: null }));
    get().flushEdits();
    const doc = get().doc;
    if (!doc) return undefined;
    const ids = opts?.clips;
    const partial = ids?.length ? partialDraft(doc, ids) : null;
    const draft = partial || structuredClone(doc);
    const result = fn(draft);
    reflow?.(draft, doc, { top: !!partial });
    if (!partial) shareRefs(doc, draft);
    linkComps(draft, doc);
    set({ doc: draft, laidOut: draft, dirty: true });
    return result;
  },

  /**
   * Change the document as one undo step. Calls with the same `coalesce` key within a moment
   * of each other, or during one gesture (beginGesture / endGesture: a slider being dragged),
   * share one step. opts: as in mutate().
   */
  commit: (fn, coalesce, opts) => {
    if (get().viewOnly) return refuse(get);
    if (opts?.frame) return hold(opts.frame, () => get().commit(fn, coalesce, { ...opts, frame: null }));
    get().flushEdits();
    const { doc, past, lastCommit } = get();
    if (!doc) return undefined;
    const now = performance.now();
    const merge = coalesce && lastCommit?.key === coalesce && (gesture > 0 || now - lastCommit.at < COALESCE_MS);
    const ids = opts?.clips;
    let draft, result;
    if (ids?.length) draft = partialDraft(doc, ids);
    if (draft) {
      const before = draft.settings?.magnetic ? timingOf(draft, ids) : '';
      result = fn(draft);
      // the edit moved or resized a clip on a magnetic timeline: other clips follow, so copy everything
      if (draft.settings?.magnetic && timingOf(draft, ids) !== before) draft = null;
      else reflow?.(draft, doc, { top: true });
    }
    if (!draft) {
      draft = structuredClone(doc);
      result = fn(draft);
      // the magnetic main track never has gaps or overlaps, whatever the edit did
      if (draft.settings?.magnetic) for (const t of draft.tracks) if (t.main) compactTrack(draft, t.id);
      reflow?.(draft, doc);
      shareRefs(doc, draft);
    }
    linkComps(draft, doc);
    set({
      doc: draft,
      laidOut: draft,
      past: merge ? past : [...past.slice(-maxHistory() + 1), doc],
      future: [],
      dirty: true,
      lastCommit: coalesce ? { key: coalesce, at: now } : null,
    });
    return result;
  },

  /** A drag of a slider or handle starts / ends: its coalesced commits make one undo step. */
  beginGesture: () => {
    gesture++;
  },
  endGesture: () => {
    gesture = Math.max(0, gesture - 1);
    get().flushEdits();
  },

  undo: () => {
    if (get().viewOnly) return;
    get().flushEdits();
    const { past, doc, future } = get();
    if (!past.length) return;
    set({ doc: past[past.length - 1], past: past.slice(0, -1), future: [doc, ...future], dirty: true, lastCommit: null });
    get().pruneSelection();
  },
  redo: () => {
    if (get().viewOnly) return;
    get().flushEdits();
    const { past, doc, future } = get();
    if (!future.length) return;
    set({ doc: future[0], future: future.slice(1), past: [...past, doc], dirty: true, lastCommit: null });
    get().pruneSelection();
  },
  pruneSelection: () => {
    // layers inside compositions count too (Advanced mode selects them)
    const ids = new Set();
    const walk = (clips) => clips.forEach((c) => (ids.add(c.id), c.nested && walk(c.nested.clips)));
    walk(get().doc.clips);
    for (const e of get().doc.comps || []) walk(e.nested.clips);
    set((s) => ({ selection: s.selection.filter((id) => ids.has(id)) }));
  },

  setTime: (t) => {
    // anywhere on the timeline, also past the last clip (the preview is black there)
    const end = openEnd(get());
    set({ time: Math.max(0, Math.min(end, t)) });
  },
  setPlaying: (playing) => {
    const was = get().playing;
    set({ playing });
    // stopping mid-frame: settle on the nearest frame when CTI snap is on
    if (was && !playing && get().prefs.ctiSnap) get().scrubTo(get().time);
  },
  /** A seek the user made (click, scrub, jump): lands on a frame when CTI snap is on. Playback uses setTime. */
  scrubTo: (t) => {
    const s = get();
    const fps = s.doc?.settings.fps || 30;
    s.setTime(s.prefs.ctiSnap ? Math.round(t * fps) / fps : t);
  },
  setZoom: (zoom) => set({ zoom: Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, zoom)) }),
  setView: (left, width) => {
    const v = get().view;
    if (v.left !== left || v.width !== width) set({ view: { left, width } });
  },
  /** additive: shift/ctrl-click toggles a single clip, or adds a group of clips. */
  select: (ids, additive = false) =>
    set((s) => {
      if (!additive) return { selection: ids, selectedMarkerId: null };
      if (ids.length === 1 && s.selection.includes(ids[0])) return { selection: s.selection.filter((x) => x !== ids[0]) };
      return { selection: [...new Set([...s.selection, ...ids])] };
    }),
  selectTrack: (selectedTrackId) => set({ selectedTrackId }),
  selectMarker: (selectedMarkerId) => set({ selectedMarkerId }),
  setClipboard: (clipboard) => set({ clipboard }),
  setKeyframeClipboard: (keyframeClipboard) => set({ keyframeClipboard }),
  setColorClipboard: (colorClipboard) => set({ colorClipboard }),

  addTask: (task) => set((s) => ({ tasks: [...s.tasks.filter((t) => t.id !== task.id), task] })),
  updateTask: (id, changes) => set((s) => ({ tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...changes } : t)) })),
  removeTask: (id) => set((s) => ({ tasks: s.tasks.filter((t) => t.id !== id) })),
  notify: (message, kind = 'info') => {
    const toast = { message, kind, at: Date.now() };
    set({ toast });
    setTimeout(() => get().toast === toast && set({ toast: null }), kind === 'error' ? 6000 : 3000);
  },

  // `at` pins updatedAt, so a copy sent to the server as the tab closes matches the local one
  save: async (thumb, at) => {
    const { doc } = get();
    if (!doc) return;
    // always later than the version before it, which may carry the server's clock (an assistant's edit)
    const saved = { ...doc, updatedAt: at || Math.max(Date.now(), (get().savedAt || 0) + 1), ...(thumb ? { thumb } : {}) };
    await db.saveProject(saved);
    // keep the thumb in the live doc without recording history
    if (get().doc?.id === doc.id) set((s) => ({ dirty: s.doc === doc ? false : s.dirty, savedAt: saved.updatedAt, doc: s.doc === doc && thumb ? { ...s.doc, thumb } : s.doc }));
  },
}));

/** How far the playhead can go on the open timeline. */
function openEnd(s) {
  if (!s.doc) return 0;
  return s.compPath.length ? compDuration(compAt(s.doc, s.compPath).holder) + 30 : timelineEnd(s.doc);
}

// ---- the open composition ------------------------------------------------------------------------

/**
 * The store as the open composition sees it: `doc` has that composition's tracks, clips, markers
 * and work area (the project's media, settings… as they are), and commit / mutate hand edits a
 * draft of the same shape. With the project itself open this is the store, untouched.
 */
let lastOpen = { from: null, to: null };
export function openScope(s) {
  if (!s.doc || !s.compPath.length) return s;
  if (lastOpen.from === s) return lastOpen.to;
  const doc = compView(s.doc, s.compPath);
  if (doc === s.doc) return s;
  // `clips` can't be copied on their own here: the draft is always a whole one
  const opts = (o) => (o?.frame ? { frame: o.frame } : undefined);
  const on = (fn) => (d) => {
    const comp = compAt(d, s.compPath);
    return fn(comp.root ? d : compDraft(d, comp.holder));
  };
  const to = { ...s, doc, commit: (fn, key, o) => s.commit(on(fn), key, opts(o)), mutate: (fn, o) => s.mutate(on(fn), opts(o)) };
  lastOpen = { from: s, to };
  return to;
}

/**
 * useStudio for everything that reads or edits "the timeline in front of the user". Panels import
 * it as useStudio; code about the whole project (saving, export, sync) keeps the plain one.
 */
export const useOpenStudio = Object.assign((sel, eq) => useStudio((s) => sel(openScope(s)), eq), {
  getState: () => openScope(useStudio.getState()),
  setState: useStudio.setState,
  subscribe: (fn) => useStudio.subscribe((s, prev) => fn(openScope(s), openScope(prev))),
});

let movedAt = -1e9; // when the paused playhead last moved
useStudio.subscribe((s, prev) => {
  if (s.time !== prev.time && !s.playing) movedAt = performance.now();
});
const REST_MS = 350;

/** For background jobs: null when nobody is dragging the playhead, else a promise for when it rests. */
export function whenNotScrubbing() {
  if (performance.now() - movedAt >= REST_MS) return null;
  return new Promise((resolve) => {
    const look = () => {
      const left = REST_MS - (performance.now() - movedAt);
      if (left > 0) setTimeout(look, left + 5);
      else resolve();
    };
    look();
  });
}

/**
 * For background jobs that use the video decoder (light copies, thumbnails): null when the preview is
 * paused and the playhead rests, else a promise for when that is so, so they never compete with it.
 */
export function whenNotPlaying() {
  if (!useStudio.getState().playing) return whenNotScrubbing();
  return new Promise((resolve) => {
    const unsub = useStudio.subscribe((st) => {
      if (st.playing) return;
      unsub();
      resolve(whenNotPlaying());
    });
  });
}

// ---- the playhead on screen --------------------------------------------------------------------

/*
 * Playback moves `time` up to once per screen refresh. Rendering React that often costs more than
 * drawing the video, so while playing the readouts (timecode, panels) follow a slower copy of it,
 * and what has to move smoothly (the playhead) is moved directly with useTimeEffect.
 */
const READOUT_MS = { low: 125, medium: 80, high: 40, ultra: 33 };
let shownTime = 0;
let shownAt = 0;
const timeListeners = new Set();
useStudio.subscribe((s, prev) => {
  if (s.time === prev.time && s.playing === prev.playing) return;
  const now = performance.now();
  if (s.playing && prev.playing && now - shownAt < READOUT_MS[perfProfile().tier]) return;
  if (s.time === shownTime) return;
  shownAt = now;
  shownTime = s.time;
  for (const fn of timeListeners) fn();
});
const subscribeTime = (fn) => {
  timeListeners.add(fn);
  return () => timeListeners.delete(fn);
};

/** The playhead's time for showing on screen: exact while paused, a few times a second while playing. */
export const useShownTime = (sel = (t) => t) => useSyncExternalStore(subscribeTime, () => sel(shownTime), () => sel(0));

/** Run fn(time) on every playhead move without rendering (and after each render of the component). */
export function useTimeEffect(fn) {
  const last = useRef(fn);
  useLayoutEffect(() => {
    last.current = fn;
    fn(useStudio.getState().time);
  });
  useLayoutEffect(() => useStudio.subscribe((s, prev) => {
    if (s.time !== prev.time) last.current(s.time);
  }), []);
}

/** Hold an edit until the next frame; a newer edit with the same key replaces it. */
function hold(key, run) {
  const i = held.findIndex((h) => h.key === key);
  if (i >= 0) held[i] = { key, run };
  else held.push({ key, run });
  if (!heldRaf) heldRaf = raf(() => {
    heldRaf = 0;
    useStudio.getState().flushEdits();
  });
  return undefined;
}

// the timeline got shorter (clips deleted or trimmed): keep the playhead on it
useStudio.subscribe((st, prev) => {
  if (st.doc === prev.doc || !st.doc) return;
  // the open composition went away (undo, deleted, an assistant's edit): the nearest one still there
  const { path } = compAt(st.doc, st.compPath);
  if (path.length !== st.compPath.length) return useStudio.setState({ compPath: path, time: carryTime(prev.doc || st.doc, st.time, prev.compPath, path), selection: [] });
  const end = openEnd(st);
  if (st.time > end) useStudio.setState({ time: end });
});

// pressing a slider or a scrubbable number starts a gesture: everything it changes until the
// pointer is released is one undo step, however long the drag pauses
if (typeof window !== 'undefined') {
  let inGesture = false;
  const end = () => {
    if (!inGesture) return;
    inGesture = false;
    useStudio.getState().endGesture();
  };
  window.addEventListener('pointerdown', (e) => {
    if (inGesture || !e.target?.closest?.('input[type="range"], [data-scrub]')) return;
    inGesture = true;
    useStudio.getState().beginGesture();
  }, true);
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  window.addEventListener('blur', end);
}

// handy in the browser console while developing (window.__studio.getState())
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') window.__studio = useStudio;

/** Look a media entry up from inside ops (they take a resolver so they stay pure). */
export const mediaResolver = () => {
  const media = useStudio.getState().doc?.media || [];
  return (id) => media.find((m) => m.id === id) || null;
};

/**
 * The part of the timeline playback stays in: the In / Out points (Advanced mode's work area).
 * Basic mode plays the whole timeline unless Loop is on, then it loops In → Out.
 */
export function workRange(s = useStudio.getState()) {
  const w = openScope(s).doc?.workArea;
  if (!w || !(w.end > w.start)) return null;
  if (s.prefs.editorMode !== 'advanced' && !s.prefs.loop) return null;
  return w;
}

/** Library id of the composition on screen, or null for the project. */
export function openCompId(s) {
  if (!s.doc || !s.compPath.length) return null;
  const { chain } = compAt(s.doc, s.compPath);
  return chain[chain.length - 1].compId || null;
}

// pre-comp layers too (Advanced mode, inside a composition)
export const selectedClips = (s) => (s.doc ? s.selection.map((id) => findClipDeep(s.doc, id)).filter(Boolean) : []);
