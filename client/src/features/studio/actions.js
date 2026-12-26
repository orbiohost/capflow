/*
 * Editor commands. Keyboard shortcuts, menus and panels all go through these, so behaviour is
 * the same wherever a command is triggered from.
 */
import { useOpenStudio as useStudio, useStudio as useProject, mediaResolver, whenNotPlaying, whenNotScrubbing, workRange } from './store';
import * as ops from './ops';
import { clipEnd, formatTime, fpsLabel, frameSize, makeClip, MARKER_COLORS, projectDuration, sourceTimeAt, uid } from './model';
import { importFile, importSequence, inspectMedia, mediaTypeOf, makeProxy, svgToKeep, wantsProxy, primeAudioBuffer, setQuietWhile } from './media';
import { isLowEnd } from './engine/device';
import { deviceCanvasMax, onPerfChange, perfProfile } from './engine/perf';
import { flattenVideoClips, onVideoLate } from './engine/frames';
import { getPlayer } from './engine/player';
import { db } from './db';
import { isHidden } from './agent/hidden';
import { encodeWav } from './engine/audio';
import { downloadBlob, exportFrame } from './engine/export';
import { fillPlaceholder } from './templates';
import { WATERMARK_TEXT, exportLimits, maxShortSide } from './plan';
import { findClip, localTime } from './scope';
import { duplicateLayers } from './advanced/order';
import { askChoice, askConfirm, askText, pickFiles } from './components/ui';
import { resolveEssential } from './advanced/essentials';
import { pickMedia } from './components/MediaPicker';
import { askPrecompose } from './components/PrecomposeDialog';
import { setParent } from '@framity/shared/studio/layers';
import { findSequences } from '@framity/shared/studio/footage';
import { isExrFile, isPdfFile, isPsdFile } from './formats';
import { parseSvg } from '@framity/shared/studio/svg';
import { MAX_SVG_LAYERS, drawingBox, svgLayers } from '@framity/shared/studio/svgLayers';
import { compAt, compBox, compDuration, compFrame, compHolds, compOf, compUses, deleteComp, duplicateComp, freeCompName, newComp, renameComp } from '@framity/shared/studio/comps';

const S = () => useStudio.getState();
const sel = () => S().selection;
const localT = (clip) => localTime(clip);
/** Every clip start and end on the timeline, sorted. */
const editPoints = () => {
  const doc = S().doc;
  if (!doc) return [];
  const set = new Set([0, projectDuration(doc)]);
  for (const c of doc.clips) {
    set.add(Math.round(c.start * 1e4) / 1e4);
    set.add(Math.round(clipEnd(c) * 1e4) / 1e4);
  }
  return [...set].sort((a, b) => a - b);
};

const fmtSec = (t) => formatTime(t, S().doc?.settings.fps || 30);
function setInOut(doc, start, end) {
  const s = Math.max(0, Math.min(start, end - 1 / 30));
  doc.workArea = { start: s, end: Math.max(s + 1 / 30, end) };
}

export const playback = {
  toggle: () => {
    // Advanced mode previews the work area: start at its beginning when the playhead is outside it
    const r = workRange();
    if (!S().playing && r && (S().time < r.start || S().time >= r.end - 1e-3)) S().setTime(r.start);
    S().setPlaying(!S().playing);
  },
  play: () => S().setPlaying(true),
  pause: () => S().setPlaying(false),
  seek: (t) => S().scrubTo(t),
  seekBy: (d) => S().scrubTo(S().time + d),
  step: (frames) => {
    const fps = S().doc?.settings.fps || 30;
    S().setPlaying(false);
    S().setTime(Math.round(S().time * fps + frames) / fps);
  },
  /** Jump to the previous / next cut or clip edge (Resolve: ↑ / ↓). */
  prevEdit: () => {
    const t = S().time;
    const pts = editPoints().filter((p) => p < t - 1e-4);
    S().setPlaying(false);
    S().setTime(pts.length ? pts[pts.length - 1] : 0);
  },
  nextEdit: () => {
    const t = S().time;
    const next = editPoints().find((p) => p > t + 1e-4);
    S().setPlaying(false);
    S().setTime(next ?? projectDuration(S().doc));
  },
  toStart: () => S().setTime(0),
  toEnd: () => S().setTime(projectDuration(S().doc)),
  /** J / K / L shuttle: J back, K pause, L play (repeat L / J for 2x / 4x jumps). */
  shuttle: (dir) => {
    if (dir === 0) return S().setPlaying(false);
    if (dir > 0) return S().playing ? S().setTime(S().time + 2) : S().setPlaying(true);
    S().setPlaying(false);
    S().setTime(S().time - 2);
  },
};

/** Expand a selection to whole groups. */
const withGroups = (ids) => [...new Set(ids.flatMap((id) => ops.linkedOf(S().doc, id)))];

// clips whose media can be fitted to the frame (the rest always fill their box)
const FITTABLE = ['video', 'image', 'gif', 'lottie'];

/**
 * Premiere / After Effects style Transform commands from the clip menu. Fit commands also put the
 * clip back in the centre at 100% (like AE's "Fit to Comp"), dropping any keyframes on those.
 */
function applyTransform(c, d, cmd, win = null) {
  const tr = c.transform;
  const drop = (...keys) => keys.forEach((k) => delete c.keyframes?.[k]);
  // inside a pre-comp smaller than the canvas (layer bounds) "the frame" is its own area: the
  // middle and the size are that area's (only for a layer in the whole frame, not a split cell)
  const b = c.box;
  const area = win && (!b || (b.x === 0 && b.y === 0 && b.w === 1 && b.h === 1)) ? win : null;
  const midX = area ? Math.round((area.x + area.w / 2 - 0.5) * 1e5) / 1e5 : 0;
  const midY = area ? Math.round((area.y + area.h / 2 - 0.5) * 1e5) / 1e5 : 0;
  const recentre = () => {
    tr.x = midX;
    tr.y = midY;
    tr.scale = 1;
    delete tr.scaleY;
    drop('x', 'y', 'scale', 'scaleY');
  };
  const fits = { fitFrame: 'contain', fillFrame: 'cover', fitWidth: 'width', fitHeight: 'height', stretch: 'fill' };
  if (fits[cmd]) {
    if (!FITTABLE.includes(c.kind)) return;
    c.fit = fits[cmd];
    recentre();
    if (area) {
      // the media is fitted to the whole canvas: scale it to fit the area instead
      const { width: W, height: H } = frameSize(d.settings);
      const m = d.media.find((x) => x.id === c.mediaId);
      const mw = m?.width || W, mh = m?.height || H;
      const aw = area.w * W, ah = area.h * H;
      const k = {
        contain: Math.min(aw / mw, ah / mh) / Math.min(W / mw, H / mh),
        cover: Math.max(aw / mw, ah / mh) / Math.max(W / mw, H / mh),
        width: area.w,
        height: area.h,
        fill: area.w,
      }[c.fit];
      tr.scale = Math.round(k * 1000) / 1000;
      if (c.fit === 'fill') tr.scaleY = Math.round(area.h * 1000) / 1000;
    }
  } else if (cmd === 'actualSize') {
    // 1 media pixel = 1 output pixel ("Set to Frame Size" off)
    const m = d.media.find((x) => x.id === c.mediaId);
    if (!FITTABLE.includes(c.kind) || !m?.width || !m?.height) return;
    const { width, height } = frameSize(d.settings);
    const box = c.box || { w: 1, h: 1 };
    c.fit = 'contain';
    recentre();
    tr.scale = Math.round((1 / Math.min((box.w * width) / m.width, (box.h * height) / m.height)) * 1000) / 1000;
  } else if (cmd === 'center') {
    tr.x = midX;
    tr.y = midY;
    drop('x', 'y');
  } else if (cmd === 'flipH') tr.flipH = !tr.flipH;
  else if (cmd === 'flipV') tr.flipV = !tr.flipV;
  else if (cmd === 'rotateCW' || cmd === 'rotateCCW' || cmd === 'rotate180') {
    const by = cmd === 'rotateCW' ? 90 : cmd === 'rotateCCW' ? -90 : 180;
    tr.rotation = (((Math.round(tr.rotation) + by) % 360) + 360) % 360;
    if (tr.rotation > 180) tr.rotation -= 360;
    drop('rotation');
  } else if (cmd === 'reset') {
    Object.assign(tr, { x: midX, y: midY, scale: 1, rotation: 0, opacity: 1, flipH: false, flipV: false });
    delete tr.scaleY;
    drop('x', 'y', 'scale', 'scaleY', 'rotation', 'opacity');
    if (FITTABLE.includes(c.kind)) c.fit = 'contain';
  }
}

export const edit = {
  undo: () => S().undo(),
  /** Run a Transform command (see applyTransform) on every selected visual clip. */
  transform: (cmd) => {
    const ids = withGroups(sel());
    if (!ids.length) return;
    const { doc, compPath } = useProject.getState();
    const comp = compPath.length ? compAt(doc, compPath) : null;
    const win = comp && !comp.root ? compFrame(comp.holder) : null;
    S().commit((d) => {
      for (const c of d.clips) if (ids.includes(c.id) && c.kind !== 'audio' && c.transform) applyTransform(c, d, cmd, win);
    });
  },
  redo: () => S().redo(),
  split: () => {
    const ids = sel();
    S().commit((d) => ops.splitAt(d, S().time, ids.length ? ids : null));
  },
  delete: (ripple = S().prefs.ripple) => {
    const ids = withGroups(sel());
    if (!ids.length) {
      const m = S().selectedMarkerId;
      if (m) S().commit((d) => (d.markers = d.markers.filter((x) => x.id !== m)));
      return;
    }
    S().commit((d) => ops.deleteClips(d, ids, ripple));
    S().select([]);
  },
  rippleDelete: () => edit.delete(true),
  copy: () => {
    const ids = withGroups(sel());
    const clips = S().doc.clips.filter((c) => ids.includes(c.id));
    if (clips.length) S().setClipboard(structuredClone(clips));
    return clips.length;
  },
  cut: () => {
    if (edit.copy()) edit.delete(false);
  },
  paste: () => {
    const clips = S().clipboard;
    if (!clips?.length) return;
    const ids = S().commit((d) => ops.pasteClips(d, clips, S().time));
    S().select(ids);
  },
  duplicate: () => {
    const ids = withGroups(sel());
    if (!ids.length) return;
    // Advanced mode: like After Effects, the copy sits right above the layer, at the same time
    S().select(S().commit((d) => (S().prefs.editorMode === 'advanced' ? duplicateLayers(d, ids) : ops.duplicateClips(d, ids))));
  },
  selectAll: () => S().select(S().doc.clips.map((c) => c.id)),
  group: () => sel().length > 1 && S().commit((d) => ops.groupClips(d, sel())),
  ungroup: () => S().commit((d) => ops.ungroupClips(d, sel())),
  /**
   * Replace a clip's media, keeping everything done to it (After Effects: Alt+drag onto a layer).
   * clipId: the clip, or the selected one. Placeholders are filled the same way.
   */
  replaceMedia: async (mediaId, clipId = sel().length === 1 ? sel()[0] : null) => {
    const s = S();
    const media = s.doc.media.find((m) => m.id === mediaId);
    const clip = clipId && s.doc.clips.find((c) => c.id === clipId);
    if (!media) return false;
    if (!clip) {
      s.notify(sel().length > 1 ? 'Select one clip to replace' : 'Select the clip to replace first', 'error');
      return false;
    }
    if (clip.locked || s.doc.tracks.find((t) => t.id === clip.trackId)?.locked) {
      s.notify('That clip is locked', 'error');
      return false;
    }
    if (clip.kind === 'placeholder') {
      const ok = s.commit((d) => fillPlaceholder(d, clipId, media));
      if (ok) s.select([clipId]);
      return !!ok;
    }
    // a pre-comp with media hooks: the media goes into a hook (which one, when it has several)
    if (clip.kind === 'compound' && ['video', 'image', 'gif'].includes(media.type)) {
      const hooks = (clip.nested?.essentials || []).filter((e) => resolveEssential(clip.nested, e)?.entry.type === 'media');
      if (hooks.length) {
        const id = hooks.length === 1 ? hooks[0].id : await askChoice({
          title: `Replace which media of “${clip.name || 'this pre-comp'}”?`,
          options: hooks.map((e, i) => ({ value: e.id, label: e.label, primary: i === 0 })),
        });
        if (!id) return false;
        const prev = clip.essentialValues?.[id];
        s.commit((d) => {
          const c = d.clips.find((x) => x.id === clipId);
          if (c) c.essentialValues = { ...(c.essentialValues || {}), [id]: { mediaId: media.id, type: media.type, duration: media.duration || 0, ...(prev?.fit ? { fit: prev.fit } : {}), ...(prev?.timing ? { timing: prev.timing } : {}) } };
        });
        s.select([clipId]);
        s.notify(`“${hooks.find((e) => e.id === id).label}” now plays “${media.name}”`);
        return true;
      }
      s.notify('This pre-comp has no media hooks: in Advanced mode, add one in Properties > Customize to replace media inside it', 'error');
      return false;
    }
    if (!ops.canReplaceWith(clip, media)) {
      s.notify(clip.kind === 'audio' ? 'A sound clip can only take audio or video' : `“${media.name}” can’t replace this kind of clip`, 'error');
      return false;
    }
    const was = clip.duration;
    const oldMedia = s.doc.media.find((m) => m.id === clip.mediaId) || null;
    s.commit((d) => ops.replaceSource(d, clipId, media, oldMedia));
    s.select([clipId]);
    const now = S().doc.clips.find((c) => c.id === clipId)?.duration ?? was;
    s.notify(now + 1e-3 < was ? `Replaced with “${media.name}” (shortened to its ${formatTime(now, s.doc.settings.fps, false)})` : `Replaced with “${media.name}”`);
    return true;
  },
  /** Replace a clip's media with one picked from the project (or imported): phones, clip menus. */
  replaceMediaPick: async (clipId = sel().length === 1 ? sel()[0] : null) => {
    const clip = clipId && S().doc.clips.find((c) => c.id === clipId);
    if (!clip) return S().notify('Select the clip to replace first', 'error');
    const m = await pickMedia({
      title: `Replace “${clip.name || clip.kind}”`,
      subtitle: 'Its effects, keyframes, position and timing stay. Tip: on a computer, Alt+drag media onto a clip.',
      accept: (x) => x.id !== clip.mediaId && (clip.kind === 'placeholder' ? ['video', 'image', 'gif'].includes(x.type) : ops.canReplaceWith(clip, x)),
    });
    if (m) edit.replaceMedia(m.id, clipId);
  },
  /**
   * Pre-compose (Premiere: nest): the selected clips move into a composition of their own, which
   * takes their place as one clip. The same command, dialog and result in Basic and Advanced
   * mode; the composition is in the Media panel from then on.
   */
  precompose: async () => {
    const ids = withGroups(sel()).filter((id) => S().doc.clips.some((c) => c.id === id));
    if (!ids.length) return S().notify('Select the clips to pre-compose');
    const choice = await askPrecompose({ doc: S().doc, ids, name: freeCompName(S().doc) });
    if (!choice) return;
    const { name } = choice;
    const { width, height } = frameSize(S().doc.settings);
    const id = S().commit((d) => {
      // layers left outside let go of parents and mattes that move in, without jumping
      for (const c of d.clips) {
        if (ids.includes(c.id)) continue;
        if (ids.includes(c.parentId)) setParent(d, c.id, null, S().time, width, height);
        if (c.matte && ids.includes(c.matte.id)) c.matte = null;
      }
      return ops.makeCompound(d, ids, name, { frame: choice.frame, ref: choice.ref, keepTiming: choice.keepTiming });
    });
    S().select(id ? [id] : []);
    if (id && choice.open) edit.openCompound(id);
  },
  /** Rename a clip of the open timeline. A pre-comp's name is its composition's: every use follows. */
  renameClip: async (id = S().selection[S().selection.length - 1]) => {
    const c = findClip(S().doc, id);
    if (!c) return;
    if (c.kind === 'compound') return edit.renameComp(c.compId);
    const name = await askText({ title: 'Rename', label: 'Name', value: c.name || '', confirmLabel: 'Rename' });
    if (name) S().commit((d) => (findClip(d, id).name = name));
  },
  renameComp: async (compId) => {
    const e = compOf(S().doc, compId);
    if (!e) return;
    const name = await askText({
      title: 'Rename pre-comp', label: 'Composition name', value: e.name, confirmLabel: 'Rename',
      validate: (v) => (S().doc.comps.some((x) => x.id !== compId && x.name === v) ? 'Another composition has that name' : null),
    });
    if (name) useProject.getState().commit((d) => renameComp(d, compId, name));
  },
  /** A new, empty composition, opened. */
  newComp: async () => {
    const name = await askText({ title: 'New composition', label: 'Composition name', value: freeCompName(S().doc, 'Comp'), confirmLabel: 'Create' });
    if (!name) return;
    const id = useProject.getState().commit((d) => newComp(d, { name }));
    S().setCompPath([id]);
  },
  /** Open a composition from the library, on its own. */
  openComp: (compId) => S().setCompPath([compId]),
  /** A separate copy. With a clip id, that clip plays the copy from now on ("make independent"). */
  duplicateComp: (compId, clipId = null) => {
    const id = S().commit((d) => duplicateComp(d, compId, clipId ? d.clips.find((c) => c.id === clipId) : null));
    const e = compOf(S().doc, id);
    if (e) S().notify(clipId ? `This clip now has its own composition: “${e.name}”` : `Made “${e.name}”, a separate copy`);
    return id;
  },
  deleteComp: async (compId) => {
    const e = compOf(S().doc, compId);
    if (!e) return;
    const n = compUses(S().doc, compId);
    if (n && !(await askConfirm({ title: `Delete “${e.name}”?`, message: `${n} clip${n === 1 ? ' uses' : 's use'} this composition and will be deleted too.`, confirmLabel: 'Delete', danger: true }))) return;
    useProject.getState().commit((d) => deleteComp(d, compId));
  },
  /** Put a composition on the open timeline (opts: { start, trackId }). */
  addComp: (compId, opts = {}) => {
    const e = compOf(S().doc, compId);
    if (!e) return null;
    const open = compAt(S().doc, S().compPath);
    if (open.chain.some((x) => x.compId && compHolds(S().doc, compId, x.compId))) {
      S().notify(`“${e.name}” can’t go inside itself`, 'error');
      return null;
    }
    const clip = makeClip('compound', { compId, name: e.name, duration: compDuration(e.nested), nested: structuredClone(e.nested), box: compBox(e.nested) });
    const start = opts.start ?? S().time;
    const id = S().commit((d) => {
      // over what is on the main track, like a title; on it when it is empty or asked for
      const main = d.tracks.find((t) => t.main);
      const over = !opts.trackId && main && d.clips.some((c) => c.trackId === main.id);
      if (advanced() && !opts.trackId && d.clips.length) return onTop(d, (trackId) => ops.placeClip(d, clip, { start, trackId }).id);
      return ops.placeClip(d, clip, { start, trackId: over ? ops.trackWithRoom(d, 'video', start, start + clip.duration).id : opts.trackId }).id;
    });
    S().select([id]);
    return id;
  },
  // ---- In / Out points (the project's work area: one range for Basic and Advanced mode) ----
  markIn: (t = S().time) => {
    const d = S().doc;
    const end = d.workArea?.end > t + 1e-3 ? d.workArea.end : Math.max(t + 1, projectDuration(d));
    S().commit((x) => setInOut(x, t, end));
    S().notify(`In point ${fmtSec(t)}`);
  },
  markOut: (t = S().time) => {
    const d = S().doc;
    const start = d.workArea && d.workArea.start < t - 1e-3 ? d.workArea.start : 0;
    S().commit((x) => setInOut(x, start, t));
    S().notify(`Out point ${fmtSec(t)}`);
  },
  /** which: 'in' | 'out' | 'both' */
  clearInOut: (which = 'both') => {
    const w = S().doc?.workArea;
    if (!w) return;
    if (which === 'both') S().commit((x) => (x.workArea = null));
    else if (which === 'in') S().commit((x) => (w.end >= projectDuration(x) - 1e-3 ? (x.workArea = null) : setInOut(x, 0, w.end)));
    else S().commit((x) => (w.start <= 1e-3 ? (x.workArea = null) : setInOut(x, w.start, Math.max(projectDuration(x), w.start + 1 / 30))));
  },
  /** Every clip and marker inside In → Out selected. */
  selectInOut: () => {
    const w = S().doc?.workArea;
    if (!w) return S().notify('Set an In and Out point first (I / O)');
    S().select(S().doc.clips.filter((c) => c.start < w.end - 1e-3 && clipEnd(c) > w.start + 1e-3).map((c) => c.id));
  },
  /** Lift: remove In → Out from the unlocked tracks and leave the gap. */
  lift: () => {
    const w = S().doc?.workArea;
    if (!w) return S().notify('Set an In and Out point first (I / O)');
    S().commit((d) => {
      ops.splitAt(d, w.start);
      ops.splitAt(d, w.end);
      const locked = new Set(d.tracks.filter((t) => t.locked).map((t) => t.id));
      d.clips = d.clips.filter((c) => locked.has(c.trackId) || !(c.start >= w.start - 1e-3 && clipEnd(c) <= w.end + 1e-3));
    });
    S().select([]);
  },
  /** Extract: remove In → Out and close the gap (ripple). */
  extract: () => {
    const w = S().doc?.workArea;
    if (!w) return S().notify('Set an In and Out point first (I / O)');
    S().commit((d) => {
      ops.cutRanges(d, [[w.start, w.end]]);
      d.workArea = null;
    });
    S().setTime(w.start);
    S().select([]);
  },
  /** Open a pre-comp of the open timeline, in the editor you are in (Basic or Advanced). */
  openCompound: (id) => S().setCompPath([...S().compPath, id]),
  /** Leave the open composition for the one that holds it. */
  closeCompound: () => {
    const p = S().compPath;
    if (p.length) S().setCompPath(p.slice(0, -1));
  },
  breakCompound: () => {
    const c = selectedClip();
    if (c?.kind !== 'compound') return;
    S().select(S().commit((d) => ops.breakCompound(d, c.id)));
  },
  detachAudio: () => {
    const c = selectedClip();
    if (c?.kind !== 'video') return;
    S().commit((d) => ops.detachAudio(d, c.id));
  },
  freezeFrame: () => {
    const c = selectedClip() || S().doc.clips.find((x) => x.kind === 'video' && S().time > x.start && S().time < clipEnd(x));
    if (!c || c.kind !== 'video') return S().notify('Put the playhead over a video clip');
    const id = S().commit((d) => ops.freezeFrame(d, c.id, S().time, 2));
    if (id) S().select([id]);
  },
  /**
   * Default transition (T): on both ends of the selected clips, or with nothing selected on the
   * clip edge nearest the playhead on any visual track.
   */
  defaultTransition: () => {
    const { type, duration } = S().prefs.defaultTransition;
    const visual = (c) => !['audio', 'adjustment'].includes(c.kind);
    const ids = sel().filter((id) => S().doc.clips.some((c) => c.id === id && visual(c)));
    if (ids.length) {
      S().commit((d) => ids.forEach((id) => (ops.setTransition(d, id, 'in', type, duration), ops.setTransition(d, id, 'out', type, duration))));
      return S().notify(`${ids.length > 1 ? `${ids.length} clips` : 'Clip'}: ${type} added at both ends`);
    }
    const t = S().time;
    let best = null;
    for (const c of S().doc.clips.filter(visual)) {
      for (const [side, at] of [['in', c.start], ['out', clipEnd(c)]]) {
        const d = Math.abs(at - t);
        if (!best || d < best.d) best = { d, id: c.id, side };
      }
    }
    if (!best) return S().notify('Add a clip first');
    S().commit((d) => ops.setTransition(d, best.id, best.side, type, duration));
    S().select([best.id]);
  },
  setLabel: (color) => {
    const ids = withGroups(sel());
    S().commit((d) => d.clips.forEach((c) => ids.includes(c.id) && (c.label = color)));
  },
  addMarker: (label = '') => {
    const t = S().time;
    S().commit((d) => d.markers.push({ id: uid('mk_'), time: t, label: label || `Marker ${d.markers.length + 1}`, color: MARKER_COLORS[d.markers.length % MARKER_COLORS.length] }));
  },
  nudge: (dt) => {
    const ids = withGroups(sel());
    if (!ids.length) return;
    S().commit((d) => {
      for (const c of d.clips) if (ids.includes(c.id)) c.start = Math.max(0, c.start + dt);
      ops.settleClips(d, ids);
    }, 'nudge');
  },
  /**
   * Change a clip with `fn(clip, doc)` as one undo step (coalesced by `key`). A `fn` that only
   * takes the clip can't touch anything else, so only that clip is copied (fast on big projects).
   */
  updateClip: (id, fn, key) => S().commit((d) => {
    const c = findClip(d, id);
    if (c) fn(c, d);
  }, key, fn.length < 2 ? { clips: [id] } : undefined),
  setProp: (clip, key, value) => S().commit((d) => ops.setAnimated(d, clip.id, key, value, localT(clip)), `${clip.id}:${key}`, { clips: [clip.id] }),
  /** Scale X or Y ('x' | 'y'); with the link on, the other axis keeps the proportions. */
  setScale: (clip, axis, value) => S().commit((d) => ops.setScale(d, clip.id, axis, value, localT(clip), clip.scaleLink !== false), `${clip.id}:scale:${axis}`, { clips: [clip.id] }),
  /** The chain icon: Scale X and Y change together (keeping their proportions), or each on its own. */
  linkScale: (clip, on) => S().commit((d) => ops.linkScale(findClip(d, clip.id), on), undefined, { clips: [clip.id] }),
  /** Same width and height scale again (Y follows X). */
  evenScale: (clip) => S().commit((d) => ops.linkScale(findClip(d, clip.id), true, true), undefined, { clips: [clip.id] }),
  toggleKeyframe: (clip, key) => S().commit((d) => ops.toggleKeyframe(d, clip.id, key, localT(clip)), undefined, { clips: [clip.id] }),
  copyKeyframes: () => {
    const c = selectedClip();
    if (c) S().setKeyframeClipboard(structuredClone(c.keyframes));
  },
  pasteKeyframes: () => {
    const c = selectedClip();
    const kf = S().keyframeClipboard;
    if (c && kf) S().commit((d) => ops.pasteKeyframes(d, c.id, kf, 0));
  },
  copyColor: () => {
    const c = selectedClip();
    if (c) {
      S().setColorClipboard(structuredClone(c.color));
      S().notify('Colour settings copied');
    }
  },
  pasteColor: () => {
    const color = S().colorClipboard;
    if (!color) return;
    const ids = sel();
    S().commit((d) => d.clips.forEach((c) => ids.includes(c.id) && (c.color = structuredClone(color))));
  },
};

/**
 * Show a clip in Effect Controls, optionally opened and scrolled to one section (and property).
 * Desktop: the Effect Controls panel of the workspace. Elsewhere (tablet, phone): the inspector
 * shows it in place of its tabs.
 */
/** Where the timeline shows keyframe diamonds (prefs.kfShow). */
export const KEYFRAME_VIEWS = [['off', 'Off'], ['selected', 'Selected clip'], ['all', 'All clips']];

/** Alt+K: Off → Selected clip → All clips → Off. */
export function cycleKeyframeView() {
  const st = S();
  const i = KEYFRAME_VIEWS.findIndex(([v]) => v === (st.prefs.kfShow || 'selected'));
  const [v, label] = KEYFRAME_VIEWS[(i + 1) % KEYFRAME_VIEWS.length];
  st.setPref('kfShow', v);
  st.notify(`Keyframes on the timeline: ${label}`);
}

export function openEffectControls(clipId, section, key, t = null) {
  const st = S();
  if (clipId && !st.selection.includes(clipId)) st.select([clipId]);
  st.focusEffectControls(clipId || st.selection[st.selection.length - 1], section || null, key || null, t);
  if (typeof document !== 'undefined' && document.querySelector('.dk-group')) st.showPanel('effectControls');
  else st.setInspectorTab('controls');
}

export const selectedClip = () => {
  const s = S();
  return findClip(s.doc, s.selection[0]);
};

// ---- media ----------------------------------------------------------------------------------

/** Import files into the project's media library. Returns the new media entries. light: false: the caller queues their light copies. */
export async function importFiles(files, folder = '', { light = true } = {}) {
  const added = [];
  const taskId = uid('task_');
  S().addTask({ id: taskId, label: `Importing ${files.length} file${files.length > 1 ? 's' : ''}`, progress: 0 });
  let i = 0;
  // numbered pictures can be one moving picture
  const { sequences, rest } = findSequences([...files], (f) => mediaTypeOf(f) === 'image' && !isPsdFile(f) && !isPdfFile(f));
  for (const s of sequences) {
    const real = s.files.filter(Boolean);
    try {
      const gone = s.files.length - real.length;
      const how = await askChoice({
        title: 'Numbered pictures', message: `${real.length} pictures are numbered in a row (${real[0].name} to ${real.at(-1).name})${gone ? `, with ${gone} missing in between` : ''}.`,
        options: [
          { value: 'one', label: 'One image sequence', description: `Plays them as a film at the project's ${fpsLabel(S().doc.settings.fps)} fps`, primary: true },
          { value: 'each', label: 'Separate pictures' },
        ],
      });
      if (how === 'each') rest.push(...real);
      else if (how) {
        const entry = await importSequence(s, folder, S().doc.settings.fps);
        S().commit((d) => d.media.push(entry));
        added.push(entry);
      }
    } catch (e) {
      S().notify(e.message, 'error');
    }
    if (!rest.includes(real[0])) S().updateTask(taskId, { progress: (i += real.length) / files.length });
  }
  for (const file of rest) {
    try {
      // files with layers become compositions (undefined: not such a file, null: cancelled)
      const at = i, during = (f) => S().updateTask(taskId, { progress: (at + f) / files.length });
      let items;
      if (isPsdFile(file)) {
        const { importPsd } = await import('./psdImport');
        const got = await importPsd(file, folder, { onProgress: during });
        items = got ? [got.item] : null;
      } else if (isPdfFile(file)) items = await (await import('./layeredImport')).importPdf(file, folder, during);
      else if (isExrFile(file)) items = await (await import('./layeredImport')).importExr(file, folder, during);
      if (items !== undefined) {
        for (const item of items || []) {
          added.push(item);
          const { name, layers, notes } = item;
          if (!notes.length) S().notify(`“${name}” is in the project as a composition with ${layers} layer${layers === 1 ? '' : 's'}`);
          else askConfirm({ title: `“${name}” opened with ${layers} layer${layers === 1 ? '' : 's'}`, message: `Not everything could be kept:\n${notes.map((n) => `• ${n[0].toUpperCase()}${n.slice(1)}`).join('\n')}`, confirmLabel: 'OK', cancelLabel: null });
        }
        S().updateTask(taskId, { progress: ++i / files.length });
        continue;
      }
      const entry = await importFile(file, folder);
      S().commit((d) => d.media.push(entry));
      added.push(entry);
    } catch (e) {
      S().notify(e.message, 'error');
    }
    S().updateTask(taskId, { progress: ++i / files.length });
  }
  S().removeTask(taskId);
  if (light) added.forEach(autoProxy);
  return added;
}

/** Queue a proxy for newly added media when it would help (see shouldAutoProxy). */
export function autoProxy(m) {
  if (shouldAutoProxy(m)) queueProxy(m.id);
}

// videos whose decoder fell behind while playing on this device (see engine/frames.js)
const lateMedia = new Set();

// phones: a longer 1080p file gets its light copy only once it has fallen behind. Converting it takes
// minutes of battery.
const PHONE_PROXY_SECONDS = 300;

/**
 * Light copies (proxies) are made where they help: every video on a weak device, files above 1080p or
 * with 10-bit colour, videos that fell behind while playing, and always for
 * files the browser can't play itself (they preview from it). With proxies On: any big file too.
 */
function shouldAutoProxy(m) {
  if (m.type !== 'video' || isHidden() || proxyDeclined.has(m.id)) return false;
  if (m.playable === false) return true;
  const { proxies } = S().prefs;
  if (!proxies) return false;
  const prof = perfProfile();
  const px = (m.width || 0) * (m.height || 0);
  const fast = prof.tier === 'medium' && m.fps > 31 && px >= 1920 * 1080;
  const long = prof.mobile && px <= 1920 * 1088 && m.duration > PHONE_PROXY_SECONDS;
  return isLowEnd() || ((px > prof.proxyPixels || m.deep) && !long) || fast || lateMedia.has(m.id) || (proxies === true && wantsProxy(m));
}

/** Proxy playback: 'auto' (light copies where they help), true (of every video), false (the originals). */
export function setProxies(mode) {
  useProject.getState().setPref('proxies', mode);
  if (mode === 'auto') return void ensureProxies();
  if (mode) for (const m of S().doc?.media || []) if (m.type === 'video' && (!m.proxy || m.proxy === 'none' || m.proxy === 'failed')) queueProxy(m.id);
}

if (typeof window !== 'undefined') {
  // a video that can't keep up from its original file: give it a light copy
  onVideoLate((mediaId) => {
    if (lateMedia.has(mediaId)) return;
    lateMedia.add(mediaId);
    const m = S().doc?.media.find((x) => x.id === mediaId);
    if (m && (m.proxy || 'none') === 'none' && shouldAutoProxy(m)) queueProxy(mediaId);
  });
  // the GPU benchmark found the device slower than it looked
  onPerfChange((next, prev) => {
    if (next.tier !== prev.tier && S().doc) ensureProxies();
  });
}

// one light copy at a time: several conversions at once can run a small device out of memory
setQuietWhile(whenNotScrubbing);
const proxyQueue = [];
let proxyNow = null; // the media id being converted
let proxyBusy = false;
let proxyStop = null; // stops the conversion that is running
const proxyDeclined = new Set(); // cancelled by the user: not started by itself again this session

/** What the media panel, the timeline and the viewer show: 0..1, 'wait', or null when it is over. */
function markOptimize(mediaId, value) {
  useStudio.setState((s) => {
    if ((s.optimize[mediaId] ?? null) === value) return s;
    const { [mediaId]: _, ...rest } = s.optimize;
    return { optimize: value === null ? rest : { ...rest, [mediaId]: value } };
  });
}

/** Queue a light copy. `again`: make it even if there is one; also clears an earlier cancel. */
export function queueProxy(mediaId, again = false) {
  proxyDeclined.delete(mediaId);
  if (proxyNow === mediaId || proxyQueue.some((q) => q.id === mediaId)) return;
  proxyQueue.push({ id: mediaId, again });
  markOptimize(mediaId, 'wait');
  if (!proxyBusy) runProxyQueue();
}

/** Stop making (or waiting to make) the light copy of a video. The original plays instead. */
export function cancelProxy(mediaId) {
  proxyDeclined.add(mediaId);
  const i = proxyQueue.findIndex((q) => q.id === mediaId);
  if (i >= 0) proxyQueue.splice(i, 1);
  if (proxyNow === mediaId) proxyStop?.abort();
  else markOptimize(mediaId, null);
}

/** The most useful one first: the video under the playhead, then those on the timeline (nearest first). */
function nextProxy() {
  const { doc, time } = useProject.getState();
  const away = new Map();
  for (const { clip, offset } of flattenVideoClips(doc?.clips || [])) {
    const from = clip.start + offset, to = clipEnd(clip) + offset;
    const d = time < from ? from - time : time >= to ? (time - to) * 2 : 0; // what comes next matters more
    away.set(clip.mediaId, Math.min(d, away.get(clip.mediaId) ?? Infinity));
  }
  let best = 0;
  proxyQueue.forEach((q, i) => {
    if ((away.get(q.id) ?? Infinity) < (away.get(proxyQueue[best].id) ?? Infinity)) best = i;
  });
  return proxyQueue.splice(best, 1)[0];
}

/** Where in a video the playhead is (seconds in the file), or the nearest place the timeline uses; null if none. */
function playheadIn(mediaId) {
  const { doc, time } = useProject.getState();
  let best = null;
  for (const { clip, offset } of flattenVideoClips(doc?.clips || [])) {
    if (clip.mediaId !== mediaId) continue;
    const local = time - offset - clip.start;
    const away = local < 0 ? -local : Math.max(0, local - clip.duration);
    if (!best || away < best.away) best = { away, t: sourceTimeAt(clip, Math.max(0, Math.min(clip.duration, local))) };
  }
  return best ? best.t : null;
}

/**
 * A conversion uses the same video decoder / encoder and CPU as playback. Strong computers have room
 * for both; elsewhere (or when the video on screen falls behind) it waits, also half way through a
 * file, until the preview is paused. Dragging the playhead always comes first.
 */
function roomToConvert() {
  const { mobile, tier } = perfProfile();
  if (!mobile && (tier === 'high' || tier === 'ultra') && !getPlayer()?.frames.late) return whenNotScrubbing();
  return whenNotPlaying();
}

async function runProxyQueue() {
  proxyBusy = true;
  try {
    // files imported together are all queued before the first is picked
    await Promise.resolve();
    while (proxyQueue.length) {
      await roomToConvert();
      if (!proxyQueue.length) break;
      const { id, again } = nextProxy();
      const m = S().doc?.media.find((x) => x.id === id);
      if (m && (again || m.proxy !== 'ready')) await generateProxy(id);
      markOptimize(id, null);
    }
  } finally {
    proxyBusy = false;
  }
}

/** After a project opens: fix stale proxy states and queue the proxies this device should have. */
export async function ensureProxies() {
  const doc = S().doc;
  if (!doc) return;
  for (const m of doc.media) {
    if (m.type !== 'video' || m.id === proxyNow) continue;
    // made on another device or under the old web address, or the tab closed while one was being made
    const have = m.proxy === 'ready' && (await db.getBlob(`${m.id}:proxy`).then(Boolean).catch(() => false));
    if (m.proxy !== 'none' && m.proxy !== 'failed' && !have) {
      useStudio.setState((s) => ({ doc: s.doc && { ...s.doc, media: s.doc.media.map((x) => (x.id === m.id ? { ...x, proxy: 'none' } : x)) } }));
    }
    if (!have && shouldAutoProxy(m)) queueProxy(m.id);
  }
}

let finishing = null;
/** Complete the media an AI assistant added (see inspectMedia), once its files are on this device. */
export function finishMedia() {
  if (isHidden()) return Promise.resolve(); // a person's device does this: it knows what it can play
  finishing ||= (async () => {
    const seen = new Set();
    for (;;) {
      const m = S().doc?.media.find((x) => x.unseen && !seen.has(x.id));
      if (!m) break;
      seen.add(m.id);
      const docId = S().doc.id;
      let found = {};
      try {
        found = await inspectMedia(m);
      } catch (e) {
        S().notify(e.message, 'error');
      }
      if (!found || S().doc?.id !== docId) continue; // the file isn't here yet: next time
      const done = (x) => {
        const { unseen, ...rest } = x;
        return { ...rest, ...found };
      };
      // not an edit of the user: no undo step
      useStudio.setState((s) => ({ doc: { ...s.doc, media: s.doc.media.map((x) => (x.id === m.id ? done(x) : x)) }, dirty: true }));
      const now = S().doc.media.find((x) => x.id === m.id);
      if (now) autoProxy(now);
    }
  })()
    .catch((e) => console.warn('[studio] could not finish new media', e))
    .finally(() => (finishing = null));
  return finishing;
}

async function generateProxy(mediaId) {
  const media = S().doc.media.find((m) => m.id === mediaId);
  const had = media.proxy === 'ready'; // made again: the old copy stays if this stops
  const setStatus = (proxy) =>
    useStudio.setState((s) => ({ doc: s.doc && { ...s.doc, media: s.doc.media.map((m) => (m.id === mediaId ? { ...m, proxy } : m)) }, dirty: true }));
  const taskId = `proxy_${mediaId}`;
  proxyNow = mediaId;
  const stop = (proxyStop = new AbortController());
  document.documentElement.dataset.optimizing = ''; // see studio.css
  S().addTask({ id: taskId, label: `Optimizing ${media.name}`, progress: 0, cancel: () => cancelProxy(mediaId) });
  markOptimize(mediaId, 0);
  if (!had) setStatus('making');
  let shown = 0;
  try {
    await makeProxy(mediaId, (p) => {
      // (whole percents: every change redraws the tiles and clips that show it)
      const pct = Math.floor(p * 100) / 100;
      if (pct === shown || stop.signal.aborted) return;
      shown = pct;
      S().updateTask(taskId, { progress: pct });
      markOptimize(mediaId, pct);
    }, roomToConvert, proxyStop.signal, () => playheadIn(mediaId));
    setStatus('ready');
  } catch (e) {
    if (e.name === 'AbortError') setStatus(had ? 'ready' : 'none');
    else {
      console.warn('[studio] optimizing failed', e);
      setStatus(had ? 'ready' : 'failed');
      S().notify(`${media.name} could not be optimized: ${e.message}`, 'error');
    }
  } finally {
    proxyNow = null;
    proxyStop = null;
    delete document.documentElement.dataset.optimizing;
    S().removeTask(taskId);
  }
}

const advanced = () => S().prefs.editorMode === 'advanced';

/** Advanced mode: what `place(trackId)` adds becomes the top layer, on a track of its own (sound: where it fits). */
function onTop(d, place) {
  const track = ops.addTrack(d, 'video', Math.max(0, d.tracks.findIndex((t) => t.type === 'video')));
  const out = place(track.id);
  if (!d.clips.some((c) => c.trackId === track.id)) d.tracks = d.tracks.filter((t) => t !== track && t.id !== track.id);
  return out;
}

// made in the editor, with no length of their own: in Advanced mode they last as long as the composition
const SPANS = ['text', 'shape', 'color', 'adjustment', 'null'];
/** Where a new layer sits in time in Advanced mode, as After Effects does: the work area, or all of it. */
export function layerSpan() {
  const { doc, compPath } = useProject.getState();
  const comp = compAt(doc, compPath);
  const w = comp.root ? doc.workArea : comp.holder.workArea;
  return w?.end > w?.start ? { start: w.start, duration: w.end - w.start } : { start: 0, duration: Math.max(0.1, comp.duration) };
}

// kinds that sit where they are put (the rest fill the frame, which covers a pre-comp's area anyway)
const PLACED = ['text', 'shape', 'sticker', 'null', 'video', 'image', 'gif', 'lottie'];
/**
 * Inside a pre-comp smaller than the canvas (layer bounds), only its own area shows: a new layer
 * moves from the middle of the canvas to the middle of that area, so it is in sight.
 */
function intoOpenArea(c) {
  const { doc, compPath } = useProject.getState();
  if (!compPath.length || !c?.transform || !PLACED.includes(c.kind)) return;
  const box = c.box;
  if (box && (box.x !== 0 || box.y !== 0 || box.w !== 1 || box.h !== 1)) return;
  const comp = compAt(doc, compPath);
  const win = !comp.root && compFrame(comp.holder);
  if (!win) return;
  const r = (v) => Math.round(v * 1e5) / 1e5;
  c.transform.x = r((c.transform.x || 0) + win.x + win.w / 2 - 0.5);
  c.transform.y = r((c.transform.y || 0) + win.y + win.h / 2 - 0.5);
}

/** Put media on the timeline at the playhead (or at `start` on `trackId`). */
export function addMedia(media, opts = {}) {
  if (media.type === 'comp') return edit.addComp(media.id, { start: opts.start, trackId: opts.trackId });
  const start = opts.start ?? S().time;
  const id = S().commit((d) => {
    const add = (trackId) => {
      const cid = ops.addMediaToTimeline(d, media, { ...opts, trackId, start }).id;
      intoOpenArea(d.clips.find((x) => x.id === cid));
      return cid;
    };
    // the first footage goes on the main track; after that, Advanced mode stacks it on top
    const stacked = advanced() && !opts.trackId && d.clips.some((c) => c.kind !== 'audio');
    return stacked ? onTop(d, add) : add(opts.trackId);
  });
  S().select([id]);
  return id;
}

export function dropOnClip(clipId, media) {
  return S().commit((d) => fillPlaceholder(d, clipId, media));
}

/**
 * Type into a text clip right on the canvas (the viewer opens a text box over it). The playhead
 * moves into the clip first when it is outside, so the text is on screen.
 */
export function editTextOnCanvas(id) {
  const st = S();
  const c = st.doc?.clips.find((x) => x.id === id);
  if (c?.kind !== 'text') return;
  if (st.time < c.start || st.time >= clipEnd(c)) st.scrubTo(c.start + Math.min(0.5, c.duration / 2));
  st.select([id]);
  // after the viewer has drawn the frame with the clip on it
  requestAnimationFrame(() => requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('studio:edit-text', { detail: id }))));
}

/** Add a generated (non-media) clip at the playhead. */
export function addClip(kind, fields = {}, opts = {}) {
  // new plain text has no shadow (styles and templates that want one say so)
  if (kind === 'text' && fields.text?.shadow === undefined) fields = { ...fields, text: { ...(fields.text || {}), shadow: false } };
  const span = advanced() && opts.start == null && SPANS.includes(kind) ? layerSpan() : null;
  const clip = makeClip(kind, { duration: 4, ...fields, ...(span && { duration: span.duration }) });
  intoOpenArea(clip);
  const add = (d, trackId) => ops.placeClip(d, clip, { start: span?.start ?? opts.start ?? S().time, trackId }).id;
  const id = S().commit((d) => (advanced() && !opts.trackId ? onTop(d, (trackId) => add(d, trackId)) : add(d, opts.trackId)));
  S().select([id]);
  return id;
}

export function addClips(clips, at = S().time) {
  const group = clips.length > 1 ? uid('g_') : null;
  const ids = S().commit((d) =>
    clips.map((c) => {
      c.groupId = group;
      const add = (trackId) => ops.placeClip(d, c, { start: at + (c.start || 0), trackId }).id;
      return advanced() ? onTop(d, add) : add();
    }),
  );
  S().select(ids);
}

/**
 * An SVG drawing (its source) as editable shape layers in the middle of the frame, at its own size
 * or as large as fits comfortably. split: a layer per part, grouped; asked when it isn't given and
 * the drawing has more than one part.
 */
export async function addSvgShapes(source, name = 'Drawing', { split } = {}) {
  try {
    const { parts, ignored } = parseSvg(source);
    if (split === undefined && parts.length > 1 && parts.length <= MAX_SVG_LAYERS) {
      const how = await askChoice({
        title: 'Add as shape layers',
        message: `"${name}" has ${parts.length} parts.`,
        options: [
          { value: 'one', label: 'One layer', description: 'Move and animate the whole drawing together', primary: true },
          { value: 'parts', label: 'A layer per part', description: 'Animate each part on its own' },
        ],
      });
      if (!how) return;
      split = how === 'parts';
    }
    const { width, height } = frameSize(S().doc.settings);
    const W = (width * 1080) / height, H = 1080;
    const box = drawingBox(parts);
    // project pixels are the drawing's own size; small icons grow to a third of the frame
    const fit = (k) => Math.min((W * k) / (box.w || 1e-9), (H * k) / (box.h || 1e-9));
    const scale = Math.min(fit(0.8), Math.max(1080 / height, fit(0.33)));
    const span = advanced() ? layerSpan() : { start: S().time, duration: 4 };
    const clips = svgLayers(parts, { scale, split: !!split, name }).map((l) => {
      const c = makeClip('shape', { name: l.name, duration: span.duration, shape: l.shape });
      c.transform.x = l.x / W;
      c.transform.y = l.y / H;
      intoOpenArea(c);
      return c;
    });
    addClips(clips, span.start);
    if (ignored.length) S().notify(`Added without what shapes can't show: ${ignored.join(', ')}`);
  } catch (e) {
    S().notify(e.message, 'error');
  }
}

/** Pick an SVG file and add it as shape layers. */
export async function importSvgShapes() {
  const [file] = await pickFiles({ accept: '.svg,image/svg+xml', multiple: false });
  if (file) await addSvgShapes(await file.text(), file.name.replace(/\.svg$/i, ''));
}

/**
 * A picture in the Media panel as shape layers. One imported before its SVG source was kept (it became
 * a PNG) asks for the SVG file once and remembers it.
 */
export async function addMediaShapes(media) {
  let { svg } = media;
  if (!svg) {
    const [file] = await pickFiles({ accept: '.svg,image/svg+xml', multiple: false });
    if (!file) return;
    const text = await file.text();
    svg = svgToKeep(text);
    if (svg) S().commit((d) => (d.media.find((m) => m.id === media.id).svg = svg));
    else svg = text; // too large to keep: the reader says so
  }
  await addSvgShapes(svg, media.name.replace(/\.\w+$/, ''));
}

/**
 * Put sounds that were made here on the timeline, all as one undo step.
 * list: [{ buffer, name, role, start (default: the playhead), made (how, to make it again), duck, fadeIn, fadeOut }].
 * A start before 0 begins inside the sound. Resolves to the clip ids.
 */
export async function addSounds(list) {
  const project = S().doc?.id;
  const entries = [];
  for (const one of list) entries.push(await storeSound(one));
  if (S().doc?.id !== project) return []; // another project was opened meanwhile
  const now = S().time;
  const ids = S().commit((d) => {
    let prefer;
    return entries.map((entry, i) => {
      const { role, start = now, duck, fadeIn, fadeOut } = list[i];
      d.media.push(entry);
      const clip = ops.clipFromMedia(entry);
      if (start < 0) {
        clip.in = Math.min(-start, clip.duration - 0.05);
        clip.duration -= clip.in;
      }
      Object.assign(clip.audio, { role: role || 'auto' }, duck && { duck: true }, fadeIn && { fadeIn }, fadeOut && { fadeOut });
      ops.placeClip(d, clip, { trackId: prefer, start: Math.max(0, start) });
      prefer ??= clip.trackId;
      return clip.id;
    });
  });
  S().select(ids);
  return ids;
}

/** Give a clip a sound that was made again: its place, volume, fades and effects stay. False: the clip is gone. */
export async function remakeSound(clipId, one) {
  const project = S().doc?.id;
  const entry = await storeSound(one);
  if (S().doc?.id !== project || !findClip(S().doc, clipId)) return false;
  return S().commit((d) => {
    d.media.push(entry);
    const clip = findClip(d, clipId);
    if (d.clips.includes(clip)) return ops.remakeSound(d, clipId, entry);
    // inside a composition its layers may overlap, so it can stay on its track
    clip.mediaId = entry.id;
    clip.name = entry.name;
    clip.in = 0;
    clip.duration = entry.duration / (clip.speed || 1);
    return true;
  });
}

async function storeSound({ buffer, name, made }) {
  const blob = encodeWav(buffer);
  const entry = { id: uid('m_'), name, type: 'audio', mime: 'audio/wav', size: blob.size, duration: buffer.duration, hasAudio: true, folder: 'Audio', createdAt: Date.now(), proxy: 'none', ...(made ? { made } : {}) };
  const saved = await db.putBlob(entry.id, blob);
  if (saved?.content) entry.content = saved.content;
  primeAudioBuffer(entry.id, buffer);
  return entry;
}

export async function saveFrame(type = 'image/png') {
  const { doc, time } = S();
  const limits = await exportLimits();
  if (limits.allowed === false) return S().notify(limits.reason, 'error');
  let { width, height } = frameSize(doc.settings);
  const k = Math.min(1, maxShortSide(limits) / Math.min(width, height), deviceCanvasMax() / Math.max(width, height));
  width = Math.round(width * k);
  height = Math.round(height * k);
  const blob = await exportFrame(doc, time, { width, height, type, watermark: limits.watermark ? WATERMARK_TEXT : null });
  downloadBlob(blob, `${doc.name.replace(/[^\w-]+/g, '_')}_${time.toFixed(2)}s.${{ 'image/png': 'png', 'image/x-exr': 'exr' }[type] || 'jpg'}`);
}

/** Run a long job as a background task with progress (and an error toast if it fails). */
/** Run a cancellable background task shown in the status bar. `extra` is stored on the task (e.g. { mediaId }). */
export async function runTask(label, fn, { rethrow = false, ...extra } = {}) {
  const id = uid('task_');
  const controller = new AbortController();
  S().addTask({ ...extra, id, label, progress: 0, cancel: () => controller.abort() });
  try {
    return await fn((p, l) => S().updateTask(id, { progress: p, ...(l ? { label: `${label}: ${l}` } : {}) }), controller.signal);
  } catch (e) {
    if (rethrow) throw e; // an assistant asked for it: it gets to hear why it failed
    if (!controller.signal.aborted) S().notify(e.message || String(e), 'error');
    return null;
  } finally {
    S().removeTask(id);
  }
}

export { mediaResolver };

// dev-only handle for the browser console and smoke tests
if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
  window.__studioActions = { interpretVideo: (...a) => import('./components/FootageDialog').then((m) => m.interpretVideo(...a)), edit, playback, importFiles, addMedia, addSounds, addClip, addClips, saveFrame, runTask, store: useProject };
  import('./ops').then((m) => (window.__studioOps = m));
  import('./engine/export').then((m) => (window.__studioExport = m));
  import('./engine/ai').then((m) => (window.__studioAi = m));
  import('./engine/audio').then((m) => (window.__studioAudio = m));
  import('./engine/player').then((m) => (window.__studioPlayer = m.getPlayer));
  import('./engine/gfx/engine').then((m) => (window.__studioGfx = m));
  import('./engine/gpu/scopes').then((m) => (window.__studioScopes = m));
  import('./engine/gfx/effects').then((m) => (window.__studioFx = m));
  import('./engine/gpu/customShader').then((m) => (window.__studioShader = m));
  import('@framity/shared/studio/shapeItems').then((m) => (window.__studioItems = m));
  import('./engine/lottie').then((m) => (window.__studioLottie = m));
  import('./engine/three/scene3d').then((m) => (window.__studio3d = m));
  import('./engine/audio').then((m) => (window.__studioAudio = m));
  import('./advanced/assistants').then((m) => (window.__studioAssist = m));
  import('./engine/gpu/device').then((m) => (window.__studioGpu = m));
  import('./engine/gpu/device').then((m) => (window.__studioGpu = m));
  import('./engine/gpu/fxEngine').then((m) => (window.__studioFxGpu = m));
  Promise.all([import('./db'), import('./model')]).then(([d, m]) => (window.__studioDb = { db: d.db, newProject: m.newProject }));
  import('./engine/loudness').then((m) => (window.__studioLoudness = m));
  import('./media').then((m) => (window.__studioMedia = m));
  import('./engine/captionRender').then((m) => (window.__studioCaptions = m));
  import('./advanced/comp').then((m) => (window.__studioComp = m));
  import('./advanced/roto').then((m) => (window.__studioRoto = m));
  import('./advanced/tracking').then((m) => (window.__studioTracking = m));
  import('./advanced/aiVideo').then((m) => (window.__studioAiVideo = m));
  import('@/features/captions/editor/store').then((m) => (window.__captionEditorStore = m.useEditorStore));
}

// ---- captions → text layers -------------------------------------------------------------------

/**
 * Turn what the caption layer shows into editable text clips (see captionsToText.js) on new
 * tracks above the others, then hide the caption layer (its transcript stays: turn it back on in
 * the Captions panel, or undo). One undo step. split: 'caption' | 'line' | 'word'.
 */
export async function convertCaptionsToText(split = 'caption') {
  const [{ timelineCaptions, captionStyle }, { captionsToTextClips }, { isGradient }] = await Promise.all([import('./captions'), import('./captionsToText'), import('./engine/paint')]);
  const doc = S().doc;
  const caps = timelineCaptions(doc);
  if (!caps.length) return S().notify('There are no captions to convert yet', 'error');
  const cap = doc.captions;
  const style = captionStyle(cap.style);
  const items = captionsToTextClips(caps, style, { split, gradient: isGradient(cap.textGradient) ? cap.textGradient : null });
  if (!items.length) return S().notify('There are no caption words to convert', 'error');
  const ids = S().commit((d) => {
    const lanes = [];
    const lane = (i) => {
      if (!lanes[i]) {
        const t = ops.addTrack(d, 'video', 0);
        t.name = i ? `Captions (text) ${i + 1}` : 'Captions (text)';
        lanes[i] = t;
      }
      return lanes[i];
    };
    for (const { clip, lane: want } of items) {
      let i = want;
      while (ops.overlaps(d, lane(i).id, clip.start, clipEnd(clip))) i++;
      clip.trackId = lane(i).id;
      d.clips.push(clip);
    }
    if (d.captions) d.captions.enabled = false;
    return items.map((x) => x.clip.id);
  });
  S().select(ids.slice(0, 1));
  const approx = style.designId ? ' (this caption design is approximated)' : '';
  S().notify(`Converted captions into ${ids.length} text layer${ids.length === 1 ? '' : 's'}${approx}. The auto captions are hidden; Ctrl+Z undoes it.`);
  return ids;
}
