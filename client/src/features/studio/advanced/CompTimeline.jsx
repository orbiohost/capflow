'use client';

/*
 * Advanced mode timeline, After Effects style: one row per layer, top layer first, with its
 * switches, blend mode, track matte and parent, and twirl-down property rows with keyframes.
 * It edits the same project Basic mode does (see comp.js).
 */
import { CompSettingsDialog } from '../shell/CompSettings';
import { shownName } from '../spelling';
import { FlowchartDialog } from './Flowchart';
import { boxAround } from '../autoLayout';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, Ghost, Headphones, Lock, Sparkles, Wind, Box, Columns3 } from 'lucide-react';
import { useRamPreview } from '../engine/ramPreview';
import { setSwitch, soloTest, switchOn } from '../engine/visibility';
import { renderTimeline } from '../engine/renderTimeline';
import { RenderBar } from '../components/CacheSettings';
import { getPlayer } from '../engine/player';
import { setExprScope } from '../engine/expressions';
import { layerSize } from '../engine/layerSize';
import { GraphEditor } from './GraphEditor';
import { RenderQueue } from './RenderQueue';
import { KeyVelocityDialog } from './KeyVelocity';
import { ScriptPanel } from './ScriptPanel';
import { trackMaskItems } from './tracking';
import { RulerMarks } from '../together/RulerMarks';
import { exponentialScale, expressionToKeyframes, sequenceLayers, smoother, timeReverse, wiggler } from './assistants';
import { exposable } from './essentials';
import { useStudio, useTimeEffect, mediaResolver } from '../store';
import * as ops from '../ops';
import { ADDABLE, addItem, hasItems, newItem, toItems } from '@framity/shared/studio/shapeItems';
import { pairKeys, pathKeys } from '@framity/shared/studio/motionPath';
import { MARKER_COLORS, SHAPE_OPERATORS, clipEnd, formatTime, frameSize, setBaseValue, splitScale, valueAt } from '../model';
import { askText, openMenu } from '../components/ui';
import { compUses, duplicateComp } from '@framity/shared/studio/comps';
import { limbOf } from '@framity/shared/studio/rig';
import { pickRig, rigMenu } from '../drawing';
import { LABEL_COLORS, MEDIA_MIME, TRANSITION_MIME } from '../components/Timeline';
import { TRANSITIONS } from '../engine/catalog';
import { COMP_MIME } from '../components/timeline/shared';
import { addMedia, edit, importFiles, playback } from '../actions';
import { applyAssist } from '../components/inspector/keyframes/ease';
import {
  commitComp, compAt, run, dropEmptyTracks, duplicateLayers, isPinned, layersOf, moveInOrder, moveLayers, mutateComp, newLayer, stepInOrder, setParent, setWorkArea, splitLayers, toCompTime, toProjectTime, trimLayer, CONTROL_TYPES, addControl, addLayerMarker, setLayerMarker, setDropdownItems, orbitNull, STEREO_MODES, removeControl, setExpression, setShapeOp, setTimeRemap, addMask, maskShape, removeMask, setMaskField, ensurePuppet, clearPaint, addEffect, effectFits,
} from './comp';
import { toggleAnchorTool } from './AnchorAligner';
import { EffectsLibrary } from '../components/effects/EffectsLibrary';
import { openPopover } from '../components/Popover';
import { GFX, GFX_BY_TYPE, GFX_GROUPS } from '../engine/gfx/effects';
import { DEFAULTS, SHAPE_GROUPS, SHAPE_OP_PROPS, propsFor, units } from './layerProps';
import './advanced.css';
import { S, near, tickStep, OUTLINE_MIN, SWITCH_COLS_W, SWITCH_COLS_SHOWN } from './compShared';
import { OutlineResizer, CtiHead, Cti } from './CompRuler';
import { ExprRow, GroupRow, LayerRow, PropRow } from './CompRows';
import { FX_GROUP, groupIds, groupRows, groupsNamed, propTree } from './propGroups';
import { useCompKeys } from './useCompKeys';
import { makeCompTools } from './compTools';
import { CompToolbar } from './CompToolbar';
import { askExplodeText } from './ExplodeText';
import { MASKABLE, textToMasks, textToShapes } from './textToOutlines';

// keyframes copied with Ctrl+C; a layer copied later takes over Ctrl+V again
let keyClip = null;

export function CompTimeline({ mobile = false } = {}) {
  const doc = useStudio((s) => s.doc);
  const rawPath = useStudio((s) => s.compPath);
  const selection = useStudio((s) => s.selection);
  const view3d = useStudio((s) => s.prefs.view3d || { kind: 'active' });
  const canvasTool = useStudio((s) => s.canvasTool);
  const trackPick = useStudio((s) => s.trackPick);
  // never narrower than the fixed columns (switches, #, name, mode, matte, parent): a saved width below
  // that would push the Parent column into the lanes
  const prefOutlineW = Math.max(OUTLINE_MIN, useStudio((s) => s.prefs.compOutlineW || 560));
  // narrow (phones, tablets, a small window): a slim layer column, the extra columns folded away
  const rootRef = useRef(null);
  const [rootW, setRootW] = useState(0);
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setRootW(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const compact = mobile || (rootW > 0 && rootW < 980);
  // Switches / Modes: the layer switches, blend mode and track matte columns (hidden until asked for)
  const [switches, setSwitches] = useState(() => typeof localStorage !== 'undefined' && localStorage.getItem('capflow:studio:aeSwitches') === '1');
  const toggleSwitches = () => setSwitches((v) => {
    try { localStorage.setItem('capflow:studio:aeSwitches', v ? '0' : '1'); } catch {}
    return !v;
  });
  // the saved width (prefs.compOutlineW) is the outline's with the switches shown, as before; with
  // them hidden it is SWITCH_COLS_W narrower. Showing them now adds their whole width (SWITCH_COLS_SHOWN)
  // to the narrow outline, so layer names keep their room, while leaving the lanes at least 240px.
  const baseW = prefOutlineW - SWITCH_COLS_W;
  const shownW = Math.max(baseW, Math.min(baseW + SWITCH_COLS_SHOWN, (rootW || 2000) - 240));
  const outlineW = compact ? Math.round(Math.max(150, Math.min(300, (rootW || 400) * 0.42))) : switches ? shownW : baseW;
  // what the resizer adds to the dragged width to get the saved one
  const hiddenW = compact ? 0 : SWITCH_COLS_W - (switches ? shownW - baseW : 0);
  const comp = useMemo(() => compAt(doc, rawPath), [doc, rawPath]);
  const path = comp.path;
  const fps = comp.holder.fps || doc.settings.fps || 30;
  const { width: W, height: H } = frameSize(doc.settings);
  const layers = useMemo(() => layersOf(comp), [comp]);
  const mediaOf = mediaResolver();

  const [open, setOpen] = useState({}); // clip id -> 'all' | [ids of the properties and groups a shortcut shows]
  /*
   * Property groups opened or closed by hand (propGroups.js): `${clipId}:${groupId}` -> true / false.
   * A layer opened whole and one a shortcut opened (~) remember theirs apart: closing Effects in the
   * whole layer must not hide the keyframes U asks for.
   */
  const [twirl, setTwirl] = useState({});
  const groupKey = (id) => (q ? `?${q}:${id}:` : `${Array.isArray(open[id]) ? '~' : ''}${id}:`);
  const toggleGroup = (clip, group, on, deep) => setTwirl((t) => ({ ...t, ...Object.fromEntries((deep ? groupIds([group]) : [group.id]).map((g) => [groupKey(clip.id) + g, on])) }));
  /** Open or close a layer with every group in it (Ctrl + click on its arrow). */
  const openWhole = (clip, on) => {
    const ids = groupIds(propTree(clip, propsFor(clip, mediaOf(clip.mediaId))));
    setTwirl((t) => ({ ...t, ...Object.fromEntries(ids.map((g) => [`${clip.id}:${g}`, on])) }));
    setOpen((o) => ({ ...o, [clip.id]: on ? 'all' : undefined }));
  };
  /** Show layers with one of their groups open: what was just added is in it. */
  const openGroup = (ids, ...groups) => {
    setTwirl((t) => ({ ...t, ...Object.fromEntries(ids.flatMap((id) => groups.map((g) => [`${id}:${g}`, true]))) }));
    setOpen((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, 'all'])) }));
  };
  // a shortcut starts from what it shows, not from what was closed the last time
  const freshTwirls = (ids) => setTwirl((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !ids.some((id) => k.startsWith(`~${id}:`)))));
  const [hideShy, setHideShy] = useState(false);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const [keySel, setKeySel] = useState([]); // [{ id, prop, t }]
  const [view, setView] = useState({ zoom: 1, start: 0 }); // zoom 1 = the whole composition in view
  const [laneW, setLaneW] = useState(800);
  const [drop, setDrop] = useState(null); // layer reorder: { y }
  const [marquee, setMarquee] = useState(null); // keyframe box selection: { x, y, w, h } in .ae-rows pixels
  const rowsRef = useRef(null);
  const [whip, setWhip] = useState(null); // pick whip line: { x0, y0, x, y }
  const [graph, setGraph] = useState(false); // Graph Editor in place of the lanes
  const [graphMode, setGraphMode] = useState('value');
  const [graphSel, setGraphSel] = useState(null); // { id, prop } shown in the Graph Editor
  const [rqOpen, setRqOpen] = useState(false);
  // Keyframe Velocity dialog: { clipId, propId, t }
  const [kvOpen, setKvOpen] = useState(null);
  const [scriptsOpen, setScriptsOpen] = useState(false);
  const [dialog, setDialog] = useState(null); // 'settings' | 'flow'
  const laneRef = useRef(null);
  const bodyRef = useRef(null);
  const pickAnchor = useRef(null); // the layer a Shift + click range starts from
  const keySelRef = useRef(keySel);
  keySelRef.current = keySel;

  // the composition went away (undo, deleted): show the nearest one still there
  useEffect(() => {
    if (path.length !== rawPath.length) S().setCompPath(path);
  }, [path, rawPath]);

  useEffect(() => {
    const el = laneRef.current, body = bodyRef.current;
    if (!el || !body) return undefined;
    // the rows' scrollbar covers the end of the lanes (the ruler has none): stop before it, with room
    // for the playhead's line, or the end of the composition and the playhead there are out of sight
    const ro = new ResizeObserver(() => setLaneW(Math.max(100, el.clientWidth - (body.offsetWidth - body.clientWidth) - 2)));
    ro.observe(el);
    ro.observe(body);
    return () => ro.disconnect();
  }, []);

  const span = comp.duration / view.zoom;
  const pps = laneW / span;
  const viewStart = Math.max(0, Math.min(view.start, comp.duration - span));
  const xOf = (t) => (t - viewStart) * pps;
  const tOf = (px) => viewStart + px / pps;
  const snapT = (t) => Math.round(t * fps) / fps;

  // Zoomed in: the view follows the playhead when the time moves (playback, clicks, keys, jumps), as
  // in Basic mode. Only when it moves: zooming or scrolling may leave it out of view on purpose.
  const lastTime = useRef(null);
  const shownRef = useRef(null); // the view on screen now, for a drag that scrolls it
  shownRef.current = { viewStart, pps };
  useTimeEffect((time) => {
    const moved = lastTime.current !== null && lastTime.current !== time;
    lastTime.current = time;
    if (!moved || view.zoom <= 1) return;
    const t = toCompTime(comp, time);
    if (t < 0 || t > comp.duration + 1e-6) return; // outside this composition
    const end = viewStart + span, pad = span * 0.04;
    if (t >= viewStart && t <= end) return;
    let start;
    if (S().playing) start = t - pad; // page along with playback
    else if (t > end && t - end < span / 2) start = t - span + pad; // just past the edge: nudge
    else if (t < viewStart && viewStart - t < span / 2) start = t - pad;
    else start = t - span / 2; // far away: centre it
    setView((v) => ({ ...v, start: Math.max(0, Math.min(comp.duration - span, start)) }));
  });
  /** Zoom with the playhead staying where it is on screen (in the middle when it was out of view). */
  const zoomTo = (zoom) => {
    const z = Math.max(1, Math.min(400, zoom)), next = comp.duration / z;
    const t = Math.max(0, Math.min(comp.duration, toCompTime(comp, S().time)));
    let at = (t - viewStart) / span;
    if (at < 0 || at > 1) at = 0.5;
    setView({ zoom: z, start: Math.max(0, Math.min(comp.duration - next, t - at * next)) });
  };

  // ---- rows ---------------------------------------------------------------------------------
  const rows = [];
  for (const layer of layers) {
    const { clip } = layer;
    if (hideShy && clip.shy) continue;
    const props = propsFor(clip, mediaOf(clip.mediaId));
    const o = open[clip.id];
    let shown = [];
    if (o || q) {
      const tree = propTree(clip, props);
      const listed = q ? new Set([...props.filter((p) => p.label.toLowerCase().includes(q)).map((p) => p.id), ...groupsNamed(tree, q)]) : Array.isArray(o) ? new Set(o) : null;
      const pre = groupKey(clip.id);
      shown = groupRows(tree, { listed, isOpen: (g) => twirl[pre + g] });
    }
    if (q && !shown.length && !clip.name?.toLowerCase().includes(q)) continue;
    rows.push({ type: 'layer', layer, twirled: !!o || (q && shown.length > 0) });
    for (const r of shown) {
      if (r.group) {
        rows.push({ type: 'group', layer, ...r });
        continue;
      }
      rows.push({ type: 'prop', layer, ...r });
      if (clip.expr?.[r.prop.id]) rows.push({ type: 'expr', layer, ...r });
    }
  }

  /**
   * Shift + drag snaps, as in After Effects: to the layers' in and out points, the keyframes on
   * screen (the properties that are open), markers, the work area, the composition's ends and the
   * playhead, whichever is within a few pixels. skipEdges: layers whose in / out points don't count
   * (the ones being moved); skipKeys: their keyframes don't either (they move along); keys: the
   * keyframes being dragged ({ id, prop, t }); cti: false when the playhead is what is dragged.
   */
  const snapPoints = ({ skipEdges = [], skipKeys = [], keys = [], cti = true } = {}) => {
    const out = [0, comp.duration];
    for (const { clip } of layers) if (!skipEdges.includes(clip.id)) out.push(clip.start, clipEnd(clip));
    for (const r of rows) {
      if (r.type !== 'prop' || skipKeys.includes(r.layer.clip.id)) continue;
      const c = r.layer.clip;
      for (const key of r.prop.keys) {
        for (const f of c.keyframes?.[key] || []) {
          if (keys.some((k) => k.id === c.id && k.prop === r.prop.id && near(k.t, f.t))) continue;
          out.push(c.start + f.t);
        }
      }
    }
    for (const m of comp.holder.markers || []) out.push(m.time);
    for (const { clip } of layers) if (!skipKeys.includes(clip.id)) for (const m of clip.markers || []) if (m.t >= 0 && m.t <= clip.duration) out.push(clip.start + m.t);
    const wa = comp.holder.workArea;
    if (wa) out.push(wa.start, wa.end);
    if (cti) out.push(compTime());
    return out;
  };
  /** The snap point nearest to t within 8 pixels, or null. */
  const snapTo = (t, pts) => {
    let best = null, d = 8 / pps;
    for (const p of pts) {
      const k = Math.abs(p - t);
      if (k <= d) (d = k), (best = p);
    }
    return best;
  };

  const compSel = selection.filter((id) => comp.clips.some((c) => c.id === id));
  const selLayers = () => S().selection.filter((id) => comp.clips.some((c) => c.id === id));
  const selectedOrAll = () => {
    const ids = selLayers();
    return ids.length ? ids : layers.map((l) => l.clip.id);
  };
  const compTime = () => toCompTime(comp, S().time);
  const seekComp = (t) => {
    S().setPlaying(false);
    S().scrubTo(toProjectTime(comp, Math.max(0, Math.min(comp.duration, t))));
  };

  // ---- actions ------------------------------------------------------------------------------
  const reveal = (ids, propIds, add) => {
    freshTwirls(ids);
    setOpen((cur) => {
      const next = { ...cur };
      for (const id of ids) {
        const base = add && Array.isArray(cur[id]) ? cur[id] : [];
        const list = [...new Set([...base, ...propIds])];
        next[id] = list.length ? list : undefined;
      }
      return next;
    });
  };
  const revealAnimated = (ids) => {
    freshTwirls(ids);
    setOpen((cur) => {
      const next = { ...cur };
      for (const id of ids) {
        const c = comp.clips.find((x) => x.id === id);
        if (!c) continue;
        const animated = propsFor(c, mediaOf(c.mediaId)).filter((p) => p.keys.some((k) => c.keyframes?.[k]?.length)).map((p) => p.id);
        next[id] = cur[id] && JSON.stringify(cur[id]) === JSON.stringify(animated) ? undefined : animated.length ? animated : undefined;
      }
      return next;
    });
  };

  /** UU: every property changed from its default, keyframed, driven by an expression, or added (effects, masks). */
  const revealModified = (ids) => {
    freshTwirls(ids);
    setOpen((cur) => {
      const next = { ...cur };
      for (const id of ids) {
        const c = comp.clips.find((x) => x.id === id);
        if (!c) continue;
        const changed = propsFor(c, mediaOf(c.mediaId)).filter((p) => {
          if (p.static || p.groupHeader) return false;
          if (p.keys.some((k) => c.keyframes?.[k]?.length) || c.expr?.[p.id]) return true;
          if (p.group === 'Effects' || p.group === 'Masks') return true;
          return p.keys.some((k) => k in DEFAULTS && Math.abs((valueAt(c, k, 0) ?? DEFAULTS[k]) - DEFAULTS[k]) > 1e-6);
        }).map((p) => p.id);
        next[id] = changed.length ? changed : undefined;
      }
      return next;
    });
  };
  /** E: the effects of the layers, by name. */
  const revealEffects = (ids, add) => {
    const having = ids.filter((id) => comp.clips.some((c) => c.id === id && propsFor(c, null).some((p) => p.groupHeader)));
    if (!having.length) return;
    reveal(having, [FX_GROUP], add);
    setTwirl((t) => ({ ...t, ...Object.fromEntries(having.map((id) => [`~${id}:${FX_GROUP}`, true])) }));
  };

  /** type: which light, or which 3D shape. */
  const addLayer = (kind, type) => {
    const id = commitComp(path, (cd, c, d) => newLayer(cd, c, kind, d.workArea, { W, H, lightType: type, mesh: type }));
    if (id) {
      S().select([id]);
      if (['camera', 'light', 'model'].includes(kind)) openGroup([id], `grp.${kind === 'model' ? 'mesh' : kind}`);
    }
  };
  const doPrecompose = edit.precompose; // the same command as in Basic mode
  const openComp = (id) => S().setCompPath([...path, id]);
  const deleteLayers = (ids) => {
    if (!ids.length) return;
    commitComp(path, (cd) => {
      const tracks = cd.clips.filter((c) => ids.includes(c.id)).map((c) => c.trackId);
      ops.deleteClips(cd, ids, false);
      dropEmptyTracks(cd, new Set(tracks));
      for (const c of cd.clips) {
        if (ids.includes(c.parentId)) c.parentId = null;
        if (c.matte && ids.includes(c.matte.id)) c.matte = null;
      }
    });
    S().select([]);
  };
  const deleteKeys = (sel) => {
    if (!sel.length) return;
    commitComp(path, (cd) => {
      for (const k of sel) {
        const c = cd.clips.find((x) => x.id === k.id);
        const prop = c && propsFor(c, mediaOf(c.mediaId)).find((p) => p.id === k.prop);
        if (!prop) continue;
        for (const key of prop.keys) {
          const frames = c.keyframes?.[key];
          const i = frames ? frames.findIndex((f) => near(f.t, k.t)) : -1;
          if (i < 0) continue;
          const [gone] = frames.splice(i, 1);
          // the last keyframe gone: the property keeps that value
          if (!frames.length) {
            delete c.keyframes[key];
            setBaseValue(c, key, gone.v);
          }
        }
      }
    });
    setKeySel([]);
  };
  /** Ctrl+C with keyframes selected: they go on the keyframe clipboard, timed from the first one. */
  const copyKeys = (sel) => {
    const items = [];
    for (const k of sel) {
      const c = comp.clips.find((x) => x.id === k.id);
      const prop = c && propsFor(c, mediaOf(c.mediaId)).find((p) => p.id === k.prop);
      for (const key of prop?.keys || []) {
        const f = c.keyframes?.[key]?.find((x) => near(x.t, k.t));
        if (f) items.push({ id: k.id, prop: k.prop, key, at: c.start + k.t, frame: structuredClone(f) });
      }
    }
    if (!items.length) return;
    const t0 = Math.min(...items.map((i) => i.at));
    keyClip = { items: items.map((i) => ({ ...i, at: i.at - t0 })), layers: S().clipboard };
    S().notify(`${sel.length} keyframe${sel.length === 1 ? '' : 's'} copied`);
  };
  /** Ctrl+V after that: at the playhead, on the selected layers (none selected: where they came from). */
  const canPasteKeys = () => !!keyClip && S().clipboard === keyClip.layers;
  const pasteKeys = () => {
    const t = compTime();
    const froms = [...new Set(keyClip.items.map((i) => i.id))];
    const ids = unlocked(selLayers());
    // keyframes of one layer go to every selected layer; those of several layers go back to their own
    const targets = froms.length === 1 && ids.length ? ids.map((id) => [froms[0], id]) : froms.map((id) => [id, id]);
    const next = [];
    commitComp(path, (cd) => {
      for (const [from, to] of targets) {
        const c = cd.clips.find((x) => x.id === to);
        if (!c || c.locked) continue;
        const props = propsFor(c, mediaOf(c.mediaId));
        const items = keyClip.items.filter((i) => i.id === from);
        if (items.some((i) => i.key === 'scaleY')) splitScale(c);
        for (const i of items) {
          const prop = props.find((p) => p.id === i.prop || p.keys.includes(i.key));
          const at = t + i.at - c.start;
          if ((!prop && i.key !== 'scaleY') || at < -1e-4 || at > c.duration + 1e-4) continue;
          c.keyframes ||= {};
          const list = (c.keyframes[i.key] ||= []).filter((f) => !near(f.t, at));
          list.push({ ...structuredClone(i.frame), t: Math.max(0, at) });
          c.keyframes[i.key] = list.sort((a, b) => a.t - b.t);
          if (!next.some((k) => k.id === to && k.prop === i.prop && near(k.t, Math.max(0, at)))) next.push({ id: to, prop: i.prop, t: Math.max(0, at) });
        }
      }
    });
    if (!next.length) return S().notify('Nothing to paste here: select a layer with the same property, with the playhead inside it');
    reveal([...new Set(next.map((k) => k.id))], [...new Set(next.map((k) => k.prop))], true);
    setKeySel(next);
  };
  const assistKeys = (sel, mode) => {
    if (!sel.length) return;
    commitComp(path, (cd) => {
      for (const k of sel) {
        const c = cd.clips.find((x) => x.id === k.id);
        const prop = c && propsFor(c, mediaOf(c.mediaId)).find((p) => p.id === k.prop);
        for (const key of prop?.keys || []) {
          const frames = c.keyframes?.[key];
          const i = frames ? frames.findIndex((f) => near(f.t, k.t)) : -1;
          if (i >= 0) applyAssist(frames, i, mode);
        }
      }
    });
  };
  const linkParent = (ids, parentId) => {
    const t = compTime();
    const ok = commitComp(path, (cd) => ids.every((id) => setParent(cd, id, parentId, t, W, H)));
    if (!ok) S().notify("A layer can't be linked to itself or to one of its own children", 'error');
  };
  // locked layers stay where they are
  const unlocked = (ids) => ids.filter((id) => !comp.clips.find((c) => c.id === id)?.locked);
  const magneticOff = (off) => off && S().notify('Magnetic main track is off now, so footage can be stacked and timed freely. Ctrl+Z brings it back.');
  /** Drop the layers just above `beforeId` (null: at the bottom). */
  const restackTo = (ids, beforeId) => ids.length && magneticOff(commitComp(path, (cd) => moveInOrder(cd, ids, beforeId)));
  /** Arrange: 'up' | 'down' | 'top' | 'bottom'. */
  const moveInStack = (dir, list = selLayers()) => {
    const ids = unlocked(list);
    if (!ids.length) return list.length && S().notify('Unlock the layer to move it');
    magneticOff(commitComp(path, (cd) => stepInOrder(cd, ids, dir)));
  };
  const duplicate = (ids) => ids.length && S().select(commitComp(path, (cd) => duplicateLayers(cd, ids)));
  /** Pre-comp layers: give `ids` (in this comp) a composition of their own; each keeps its name. */
  const ownComps = (cd, draft, ids) => {
    const made = [];
    for (const id of ids) {
      const c = cd.clips.find((x) => x.id === id);
      if (c?.kind === 'compound' && c.compId && duplicateComp(draft, c.compId, c)) made.push(c.name);
    }
    return made;
  };
  /** Duplicate, with every pre-comp among them a separate copy: editing it never changes the original. */
  const duplicateUnique = (ids) => {
    let made = [];
    const copies = S().commit((d) => run(d, path, (cd, _comp, draft) => {
      const out = duplicateLayers(cd, ids);
      made = ownComps(cd, draft, out);
      return out;
    }));
    if (!copies?.length) return;
    S().select(copies);
    if (made.length) S().notify(made.length === 1 ? `Made “${made[0]}”, a separate pre-comp` : `Made ${made.length} separate pre-comps`);
  };
  /** "Make independent": this use of a shared pre-comp gets its own copy (works at any depth). */
  const makeUnique = (id) => {
    let made = [];
    S().commit((d) => run(d, path, (cd, _comp, draft) => { made = ownComps(cd, draft, [id]); }));
    if (made.length) S().notify(`This layer now has its own pre-comp: “${made[0]}”`);
  };

  // ---- pointer helpers ----------------------------------------------------------------------
  const drag = (e, onMove, onUp) => {
    const move = (ev) => onMove(ev);
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      onUp?.(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const laneX = (ev) => ev.clientX - (laneRef.current?.getBoundingClientRect().left || 0);

  /**
   * Box-select keyframes: drag on empty space in the keyframe area. Shift adds to the selection,
   * Ctrl / ⌘ toggles what the box covers. A click without a drag clears it. The view scrolls when
   * the box reaches the top or bottom edge.
   */
  const startMarquee = (e, clearLayers) => {
    const rows = rowsRef.current, body = bodyRef.current;
    if (!rows || !body) return;
    const add = e.shiftKey, toggle = e.ctrlKey || e.metaKey;
    const base = add || toggle ? keySelRef.current : [];
    const r0 = rows.getBoundingClientRect();
    const x0 = Math.max(outlineW, e.clientX - r0.left), y0 = e.clientY - r0.top;
    const keyOf = (el) => ({ id: el.dataset.kfId, prop: el.dataset.kfProp, t: Number(el.dataset.kfT) });
    const same = (a, b) => a.id === b.id && a.prop === b.prop && near(a.t, b.t);
    let moved = false, last = null, raf = 0;
    const update = (ev) => {
      last = ev;
      const r = rows.getBoundingClientRect();
      const x1 = Math.max(outlineW, Math.min(r.width, ev.clientX - r.left)), y1 = Math.max(0, Math.min(r.height, ev.clientY - r.top));
      const box = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      setMarquee(box);
      const hits = [];
      for (const el of rows.querySelectorAll('.ae-key[data-kf-id]')) {
        const k = el.getBoundingClientRect();
        const cx = k.left + k.width / 2 - r.left, cy = k.top + k.height / 2 - r.top;
        if (cx >= box.x - 4 && cx <= box.x + box.w + 4 && cy >= box.y - 4 && cy <= box.y + box.h + 4) hits.push(keyOf(el));
      }
      let next;
      if (toggle) next = [...base.filter((k) => !hits.some((h) => same(h, k))), ...hits.filter((h) => !base.some((k) => same(h, k)))];
      else next = [...base, ...hits.filter((h) => !base.some((k) => same(h, k)))];
      setKeySel(next);
    };
    // keep the box growing while the pointer rests near an edge (the rows scroll under it)
    const edgeScroll = () => {
      raf = 0;
      if (!last) return;
      const b = body.getBoundingClientRect();
      const dy = last.clientY < b.top + 24 ? -12 : last.clientY > b.bottom - 24 ? 12 : 0;
      if (!dy) return;
      body.scrollTop += dy;
      update(last);
      raf = requestAnimationFrame(edgeScroll);
    };
    drag(e, (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      moved = true;
      update(ev);
      if (!raf) raf = requestAnimationFrame(edgeScroll);
    }, () => {
      cancelAnimationFrame(raf);
      setMarquee(null);
      if (moved) return;
      // a plain click on empty space
      if (!add && !toggle) setKeySel([]);
      if (clearLayers && !add && !toggle) S().select([]);
    });
  };

  // media, compositions and files dropped on the timeline: new layers from the time they land on
  // (over the layer names: from the playhead)
  // Alt + media: replace the layer under the pointer, or the selected layer (After Effects)
  const replaceRow = useRef(null);
  const markReplace = (el) => {
    if (replaceRow.current === el) return;
    replaceRow.current?.classList.remove('drop-replace');
    el?.classList.add('drop-replace');
    replaceRow.current = el;
  };
  const replaceTarget = (e) => {
    const row = e.target.closest?.('[data-layer-row]');
    if (row) return row;
    const ids = S().selection;
    return ids.length === 1 ? rootRef.current?.querySelector(`[data-layer-row="${CSS.escape(ids[0])}"]`) || null : null;
  };
  const onDragOver = (e) => {
    // a transition from the Transitions panel: onto the layer under the pointer
    if (e.dataTransfer.types.includes(TRANSITION_MIME)) {
      const row = e.target.closest?.('[data-layer-row]');
      if (!row) return markReplace(null);
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return markReplace(row);
    }
    if (![MEDIA_MIME, COMP_MIME, 'Files'].some((x) => e.dataTransfer.types.includes(x))) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    markReplace(e.altKey && e.dataTransfer.types.includes(MEDIA_MIME) ? replaceTarget(e) : null);
  };
  /** A transition dropped on a layer: at its start (left half of the bar) or its end (right half). */
  const dropTransition = (e, type) => {
    const id = e.target.closest?.('[data-layer-row]')?.dataset.layerRow;
    const clip = id && comp.clips.find((c) => c.id === id);
    if (!clip || ['audio', 'camera', 'light', 'adjustment'].includes(clip.kind)) return S().notify('Drop the transition on a visual layer', 'error');
    const t = laneX(e) >= 0 ? tOf(laneX(e)) : compTime();
    const side = t < clip.start + clip.duration / 2 ? 'in' : 'out';
    commitComp(path, (cd) => ops.setTransition(cd, id, side, type, S().prefs.defaultTransition?.duration || 0.5));
    S().select([id]);
    S().notify(`${TRANSITIONS.find((x) => x.id === type)?.name || 'Transition'} added at the layer ${side === 'in' ? 'start' : 'end'}`);
  };
  const onDragLeave = (e) => {
    if (!e.currentTarget.contains(e.relatedTarget)) markReplace(null);
  };
  const onDropMedia = async (e) => {
    const transition = e.dataTransfer.getData(TRANSITION_MIME);
    if (transition) {
      e.preventDefault();
      markReplace(null);
      return dropTransition(e, transition);
    }
    const mediaId = e.dataTransfer.getData(MEDIA_MIME), compId = e.dataTransfer.getData(COMP_MIME);
    const files = [...(e.dataTransfer.files || [])];
    const target = replaceRow.current;
    markReplace(null);
    if (!mediaId && !compId && !files.length) return;
    e.preventDefault();
    if (mediaId && e.altKey) return edit.replaceMedia(mediaId, target?.dataset.layerRow || replaceTarget(e)?.dataset.layerRow);
    const overLanes = laneX(e) >= 0;
    const start = overLanes ? snapT(Math.max(0, tOf(laneX(e)))) : compTime();
    if (compId) return edit.addComp(compId, { start });
    const added = mediaId ? S().doc.media.filter((m) => m.id === mediaId) : await importFiles(files);
    let at = start;
    for (const m of added) {
      addMedia(m, { start: at });
      at += m.type === 'image' ? 5 : m.duration || 5;
    }
  };

  const onRulerDown = (e) => {
    if (e.button !== 0) return;
    // Shift: the playhead snaps to in / out points, keyframes on screen, markers and the work area
    let pts = null;
    const at = (ev) => {
      // the view as it is now: dragging past an edge scrolls it
      const t = shownRef.current.viewStart + laneX(ev) / shownRef.current.pps;
      if (!ev.shiftKey) return snapT(t);
      pts ||= snapPoints({ cti: false });
      return snapTo(t, pts) ?? snapT(t);
    };
    seekComp(at(e));
    drag(e, (ev) => seekComp(at(ev)));
  };

  const onWorkAreaDown = (e, part) => {
    e.stopPropagation();
    const w0 = comp.holder.workArea || { start: 0, end: comp.duration };
    const t0 = tOf(laneX(e));
    let first = true;
    drag(e, (ev) => {
      if (first) S().checkpoint();
      first = false;
      const dt = tOf(laneX(ev)) - t0;
      const len = w0.end - w0.start;
      mutateComp(path, (d) => {
        if (part === 'start') setWorkArea(d, snapT(Math.max(0, w0.start + dt)), w0.end);
        else if (part === 'end') setWorkArea(d, w0.start, snapT(Math.min(comp.duration, w0.end + dt)));
        else {
          const s = snapT(Math.max(0, Math.min(comp.duration - len, w0.start + dt)));
          setWorkArea(d, s, s + len);
        }
      });
    });
  };

  /**
   * Click selection, the same on a layer's name, number and bar: a click selects one layer,
   * Ctrl / ⌘ adds or removes one, Shift selects every shown layer from the last one clicked to
   * this one (a second Shift + click resizes that range), Ctrl + Shift adds the range.
   * The clicked layer always ends up last in the selection.
   */
  const pickLayer = (e, id) => {
    const cur = selLayers();
    const toggle = e.ctrlKey || e.metaKey;
    if (e.shiftKey) {
      const shown = rows.filter((r) => r.type === 'layer').map((r) => r.layer.clip.id);
      const from = cur.includes(pickAnchor.current) ? pickAnchor.current : cur.at(-1);
      const a = shown.indexOf(from), b = shown.indexOf(id);
      const range = a < 0 ? [id] : shown.slice(Math.min(a, b), Math.max(a, b) + 1);
      pickAnchor.current = a < 0 ? id : from;
      S().select([...new Set([...(toggle ? cur : []), ...range])].filter((x) => x !== id).concat(id));
      return;
    }
    pickAnchor.current = id;
    if (!toggle) S().select([id]);
    else S().select(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  };

  const onBarDown = (e, layer, part) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const { clip } = layer;
    const mod = e.shiftKey || e.ctrlKey || e.metaKey;
    if (clip.locked) return void (mod && pickLayer(e, clip.id));
    // on a selected layer the click counts on release, so a drag still moves the whole selection
    const was = S().selection.includes(clip.id);
    if (!was) pickLayer(e, clip.id);
    const x0 = e.clientX;
    let moved = false;
    const ids = part === 'body' ? selLayers().filter((id) => !comp.clips.find((c) => c.id === id)?.locked) : [clip.id];
    const pinned = part === 'body' && ids.some((id) => isPinned(comp, layers.find((l) => l.clip.id === id)));
    const orig = Object.fromEntries(ids.map((id) => [id, comp.clips.find((c) => c.id === id).start]));
    const ctiT = compTime();
    let pts = null;
    const len = clipEnd(clip) - clip.start;
    drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) {
        S().checkpoint();
        // the magnetic main track would pull the footage straight back
        if (pinned) {
          S().mutate((d) => (d.settings.magnetic = false));
          magneticOff(true);
        }
      }
      moved = true;
      if (part === 'body') {
        let dt = (ev.clientX - x0) / pps;
        const lead = orig[clip.id] + dt;
        // Shift: its in or out point (whichever is nearer) snaps to the other layers' in / out
        // points, keyframes on screen, markers, the work area and the playhead
        let snapped = null;
        if (ev.shiftKey) {
          pts ||= snapPoints({ skipEdges: ids, skipKeys: ids });
          const a = snapTo(lead, pts), b = snapTo(lead + len, pts);
          snapped = a != null && (b == null || Math.abs(a - lead) <= Math.abs(b - lead - len)) ? a : b != null ? b - len : null;
        }
        // otherwise the in point snaps to the playhead, or to frames
        dt = (snapped ?? (Math.abs(lead - ctiT) * pps < 6 ? ctiT : snapT(lead))) - orig[clip.id];
        mutateComp(path, (cd, c) => moveLayers(cd, c, orig, dt));
      } else {
        let t = tOf(laneX(ev));
        // Shift: the edge snaps to the other layers' in / out points, keyframes on screen (its
        // own too: they stay put while it is trimmed), markers, the work area and the playhead
        if (ev.shiftKey) pts ||= snapPoints({ skipEdges: [clip.id] });
        const snapped = ev.shiftKey ? snapTo(t, pts) : null;
        t = snapped ?? (Math.abs(t - ctiT) * pps < 6 ? ctiT : snapT(t));
        mutateComp(path, (cd, c) => trimLayer(cd, c, clip.id, part, t));
      }
    }, (ev) => {
      if (was && !moved && ev.type !== 'pointercancel') pickLayer(e, clip.id);
    });
  };

  /** A layer marker: click goes there, drag moves it (Shift snaps). */
  const onMarkerDown = (e, clip, m) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const x0 = e.clientX;
    let moved = false, pts = null;
    drag(e, (ev) => {
      if (clip.locked || (!moved && Math.abs(ev.clientX - x0) < 3)) return;
      if (!moved) S().checkpoint();
      moved = true;
      const target = clip.start + m.t + (ev.clientX - x0) / pps;
      if (ev.shiftKey) pts ||= snapPoints({ skipKeys: [clip.id] });
      const at = (ev.shiftKey ? snapTo(target, pts) : null) ?? snapT(target);
      mutateComp(path, (cd) => setLayerMarker(cd, clip.id, m.id, { t: at - clip.start }));
    }, (ev) => {
      if (!moved && ev.type !== 'pointercancel') seekComp(clip.start + m.t);
    });
  };
  const markerMenu = (e, clip, m) => {
    const set = (changes) => commitComp(path, (cd) => setLayerMarker(cd, clip.id, m.id, changes));
    openMenu(e, [
      { heading: m.label },
      { label: 'Go to marker', onClick: () => seekComp(clip.start + m.t) },
      { label: 'Rename…', disabled: clip.locked, onClick: async () => {
        const label = await askText({ title: 'Rename marker', label: 'Marker label', value: m.label, confirmLabel: 'Rename' });
        if (label) set({ label });
      } },
      { label: 'Colour', swatches: MARKER_COLORS, value: m.color, onPick: (color) => color && set({ color }) },
      '-',
      { label: 'Delete marker', danger: true, disabled: clip.locked, onClick: () => set(null) },
    ]);
  };
  /** A marker on the given layers at the playhead (those it is over). */
  const markLayers = (ids) => {
    const t = compTime();
    const on = unlocked(ids).filter((id) => {
      const c = comp.clips.find((x) => x.id === id);
      return c && t >= c.start - 1e-4 && t <= clipEnd(c) + 1e-4;
    });
    if (!on.length) return S().notify(ids.length ? 'Move the playhead over the layer first' : 'Select a layer to put a marker on');
    commitComp(path, (cd) => on.forEach((id) => addLayerMarker(cd, id, t - cd.clips.find((c) => c.id === id).start)));
  };

  const onKeyDownDiamond = (e, clip, prop, t) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const me = { id: clip.id, prop: prop.id, t };
    const same = (k) => k.id === me.id && k.prop === me.prop && near(k.t, me.t);
    let sel = keySelRef.current;
    if (e.shiftKey) sel = sel.some(same) ? sel.filter((k) => !same(k)) : [...sel, me];
    else if (!sel.some(same)) sel = [me];
    setKeySel(sel);
    if (clip.locked) return;
    const snapshot = new Map(sel.map((k) => [k.id, structuredClone(comp.clips.find((c) => c.id === k.id)?.keyframes || {})]));
    const x0 = e.clientX;
    let moved = false;
    let dt = 0;
    const span = (k) => comp.clips.find((c) => c.id === k.id)?.duration ?? 0;
    let pts = null;
    drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) S().checkpoint();
      moved = true;
      const target = clip.start + t + (ev.clientX - x0) / pps;
      // Shift: snaps to the playhead, the other keyframes on screen, in / out points and markers
      if (ev.shiftKey) pts ||= snapPoints({ keys: sel });
      const snapped = ev.shiftKey ? snapTo(target, pts) : null;
      dt = (snapped ?? snapT(target)) - clip.start - t;
      mutateComp(path, (cd) => {
        const grabbed = [];
        for (const [id, kf] of snapshot) {
          const c = cd.clips.find((x) => x.id === id);
          if (c) c.keyframes = structuredClone(kf);
        }
        for (const k of sel) {
          const c = cd.clips.find((x) => x.id === k.id);
          const p = c && propsFor(c, mediaOf(c.mediaId)).find((x) => x.id === k.prop);
          for (const key of p?.keys || []) {
            const f = c.keyframes[key]?.find((x) => near(x.t, k.t));
            if (f) grabbed.push([f, Math.max(0, Math.min(c.duration, k.t + dt)), c.keyframes[key]]);
          }
        }
        for (const [f, nt] of grabbed) f.t = nt;
        for (const [, , list] of grabbed) list.sort((a, b) => a.t - b.t);
      });
    }, () => {
      if (moved) setKeySel(sel.map((k) => ({ ...k, t: Math.max(0, Math.min(span(k), k.t + dt)) })));
    });
  };

  const roving = (clip, t) => !!clip.keyframes?.x?.find((f) => near(f.t, t))?.rove;
  const rove = (sel, on) => {
    const n = commitComp(path, (cd) => {
      let done = 0;
      for (const k of sel) {
        const c = k.prop === 'position' && cd.clips.find((x) => x.id === k.id);
        if (!c) continue;
        pairKeys(c, (key, at) => valueAt(c, key, at));
        const keys = pathKeys(c), i = keys.findIndex((q) => near(q.t, k.t));
        // the first and the last say when the move starts and ends
        if (i < 1 || i >= keys.length - 1) continue;
        for (const f of [keys[i].x, keys[i].y]) {
          if (on) f.rove = true;
          else delete f.rove;
        }
        done++;
      }
      return done;
    });
    if (!n) S().notify('The first and last keyframes keep their time: pick one between them');
    else setKeySel([]);
  };

  const keyMenu = (e, clip, prop, t) => {
    const me = { id: clip.id, prop: prop.id, t };
    const sel = keySelRef.current.some((k) => k.id === me.id && k.prop === me.prop && near(k.t, t)) ? keySelRef.current : [me];
    setKeySel(sel);
    // words and menu choices hold until the next keyframe: there is nothing to ease
    openMenu(e, [
      ...(prop.hold ? [] : [
      { label: 'Linear', onClick: () => assistKeys(sel, 'linear') },
      { label: 'Easy Ease', shortcut: 'F9', onClick: () => assistKeys(sel, 'easy') },
      { label: 'Easy Ease In', shortcut: 'Shift+F9', onClick: () => assistKeys(sel, 'easeIn') },
      { label: 'Easy Ease Out', shortcut: 'Ctrl+Shift+F9', onClick: () => assistKeys(sel, 'easeOut') },
      { label: 'Smooth (Auto Bezier)', onClick: () => assistKeys(sel, 'smooth') },
      { label: 'Toggle Hold Keyframe', onClick: () => assistKeys(sel, 'hold') },
      prop.id === 'position' && { label: `${roving(clip, t) ? '✓  ' : ''}Rove Across Time`, title: 'The keyframe keeps its place and finds its own time, so the speed is even', onClick: () => rove(sel, !roving(clip, t)) },
      { label: 'Keyframe Velocity…', disabled: sel.length > 1 || !!prop.paint || !!prop.hold, onClick: () => setKvOpen({ clipId: clip.id, propId: prop.id, t }) },
      '-',
      ]),
      { label: sel.length > 1 ? `Copy ${sel.length} keyframes` : 'Copy keyframe', shortcut: 'Ctrl+C', onClick: () => copyKeys(sel) },
      { label: 'Go to keyframe time', onClick: () => seekComp(clip.start + t) },
      sel.length > 1 && { label: 'Time-Reverse Keyframes', onClick: () => commitComp(path, (cd) => {
        const byLayer = {};
        for (const k of sel) {
          const c = cd.clips.find((x) => x.id === k.id);
          const p = c && propsFor(c, mediaOf(c.mediaId)).find((x) => x.id === k.prop);
          for (const key of p?.keys || []) ((byLayer[k.id] ||= {})[key] ||= []).push(k.t);
        }
        for (const [id, picks] of Object.entries(byLayer)) timeReverse(cd, id, picks);
      }) },
      { label: sel.length > 1 ? `Delete ${sel.length} keyframes` : 'Delete keyframe', shortcut: 'Del', onClick: () => deleteKeys(sel) },
    ]);
  };

  const startWhip = (e, clip) => {
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const x0 = r.left + r.width / 2, y0 = r.top + r.height / 2;
    setWhip({ x0, y0, x: e.clientX, y: e.clientY });
    drag(e, (ev) => setWhip({ x0, y0, x: ev.clientX, y: ev.clientY }), (ev) => {
      setWhip(null);
      const target = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-layer]')?.dataset.layer;
      if (!target || target === clip.id) return;
      const ids = S().selection.includes(clip.id) ? selLayers() : [clip.id];
      linkParent(ids.filter((id) => id !== target), target);
    });
  };

  const startReorder = (e, layer) => {
    if (e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    const { clip } = layer;
    const add = e.ctrlKey || e.metaKey;
    const was = selLayers().includes(clip.id);
    // a plain press on a selected layer waits for the release: it may be a drag of them all
    if (e.shiftKey || add || !was) pickLayer(e, clip.id);
    setKeySel([]);
    if (add && was && !e.shiftKey) return;
    const ids = unlocked(selLayers());
    const y0 = e.clientY;
    let active = false;
    let before = undefined;
    let last = null, raf = 0;
    const edge = () => {
      raf = 0;
      const b = bodyRef.current?.getBoundingClientRect();
      if (!b || !last) return;
      const dy = last.clientY < b.top + 24 ? -8 : last.clientY > b.bottom - 24 ? 8 : 0;
      if (!dy) return;
      bodyRef.current.scrollTop += dy;
      place(last);
      raf = requestAnimationFrame(edge);
    };
    const place = (ev) => {
      const els = [...(bodyRef.current?.querySelectorAll('[data-layer-row]') || [])];
      const box = bodyRef.current.getBoundingClientRect();
      before = null;
      let y = null;
      for (const el of els) {
        const r = el.getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) {
          before = el.dataset.layerRow;
          y = r.top;
          break;
        }
      }
      if (y == null && els.length) y = els[els.length - 1].getBoundingClientRect().bottom;
      setDrop({ y: y - box.top + bodyRef.current.scrollTop, ids });
    };
    drag(e, (ev) => {
      if (!active && Math.abs(ev.clientY - y0) < 5) return;
      if (!active && !ids.length) return;
      active = true;
      last = ev;
      place(ev);
      if (!raf) raf = requestAnimationFrame(edge);
    }, (ev) => {
      cancelAnimationFrame(raf);
      setDrop(null);
      // a click on one of several selected layers: just that one
      if (!active) return void (ev.type !== 'pointercancel' && !e.shiftKey && !add && was && pickLayer(e, clip.id));
      if (ev.type === 'pointercancel') return;
      restackTo(ids, before);
    });
  };

  const layerMenu = (e, layer) => {
    const { clip } = layer;
    if (!S().selection.includes(clip.id)) S().select([clip.id]);
    const ids = S().selection.includes(clip.id) ? selLayers() : [clip.id];
    const t = compTime();
    openMenu(e, [
      clip.kind === 'compound' && { label: 'Open pre-comp', shortcut: 'Double-click', onClick: () => openComp(clip.id) },
      clip.kind === 'compound' && clip.nested?.protect?.length && { label: `${clip.fit === false ? '' : '✓  '}Fit the pre-comp to this layer's length`.replace("'", '’'), onClick: () => commitComp(path, (cd) => {
        const c = cd.clips.find((x) => x.id === clip.id);
        if (c.fit === false) delete c.fit;
        else c.fit = false;
      }) },
      clip.kind === 'compound' && { label: 'Make independent (a separate copy)', disabled: compUses(doc, clip.compId) < 2, onClick: () => makeUnique(clip.id) },
      clip.kind === 'compound' && { label: 'Show in Media', onClick: () => S().showPanel('project') },
      clip.kind === 'compound' && { label: 'Save as Motion Graphics template…', onClick: () => saveTemplate(clip) },
      !['audio', 'camera', 'light'].includes(clip.kind) && { label: 'Anchor Point…', shortcut: 'Ctrl+Alt+A', onClick: () => (S().select([clip.id]), S().anchorTool || toggleAnchorTool()) },
      owner && clip.kind !== 'audio' && { label: 'Add to Customize', items: exposable(clip).map((x) => ({ label: x.label, onClick: () => expose(clip, x.type, null, `${clip.name || clip.kind} ${x.label}`) })) },
      { label: clip.kind === 'compound' ? 'Rename pre-comp…' : 'Rename…', onClick: () => rename(clip) },
      clip.kind === 'text' && ids.length === 1 && { label: 'Text', items: [
        { label: 'Explode text (lines, words, characters)…', onClick: () => (S().select([clip.id]), askExplodeText()) },
        '-',
        { label: 'Create shapes from text', onClick: () => textToShapes(clip.id) },
        { label: 'Create shapes from text, one layer per character', onClick: () => textToShapes(clip.id, { perChar: true }) },
        '-',
        { label: 'Create masks from text (on a new solid)', onClick: () => textToMasks(clip.id) },
        { label: 'Create masks from text on', items: comp.clips.filter((c) => c.id !== clip.id && MASKABLE(c)).map((c) => ({
          label: c.name || c.kind, onClick: () => textToMasks(clip.id, { targetId: c.id }),
        })), disabled: !comp.clips.some((c) => c.id !== clip.id && MASKABLE(c)) },
      ] },
      ['video', 'image', 'gif', 'audio', 'placeholder'].includes(clip.kind) && ids.length === 1 && { label: 'Replace layer source…', shortcut: 'Alt+drag', onClick: () => edit.replaceMediaPick(clip.id) },
      ['video', 'audio'].includes(clip.kind) && !clip.keyframes?.remap?.length && {
        label: `${clip.reverse ? '✓  ' : ''}Time-Reverse Layer`,
        onClick: () => commitComp(path, (cd) => cd.clips.filter((c) => ids.includes(c.id) && ['video', 'audio'].includes(c.kind)).forEach((c) => (c.reverse = !clip.reverse))),
      },
      clip.keyframes?.remap?.length > 1 && { label: 'Time-Reverse Layer (its time remap)', onClick: () => commitComp(path, (cd) => timeReverse(cd, clip.id, { remap: [] })) },
      ['video', 'audio', 'gif', 'compound'].includes(clip.kind) && {
        label: clip.keyframes?.remap?.length ? 'Disable time remapping' : 'Enable time remapping',
        shortcut: 'Ctrl+Alt+T',
        onClick: () => toggleRemap(clip),
      },
      clip.kind === 'shape' && !hasItems(clip.shape) && { label: 'Edit contents (groups, fills, strokes)', onClick: () => (commitComp(path, (cd) => toItems(cd.clips.find((c) => c.id === clip.id))), openGroup([clip.id], 'grp.contents')) },
      clip.kind === 'shape' && { label: 'Add', items: contentsItems(clip) },
      clip.kind !== 'audio' && { label: 'Effect', items: effectMenu(ids) },
      { label: 'Keyframe Assistant', items: [
        { label: `Sequence Layers${ids.length > 1 ? '' : ' (select 2 or more)'}…`, disabled: ids.length < 2, onClick: async () => {
          const o = Number(await askText({ title: 'Sequence Layers', label: 'Overlap (seconds, 0 for back to back)', value: '0' }));
          if (o >= 0) commitComp(path, (cd) => sequenceLayers(cd, ids, o));
        } },
        { label: 'Convert Audio to Keyframes', onClick: audioKeys },
        clip.kind !== 'audio' && ids.length === 1 && { label: 'Motion Sketch (drag in the viewer)', onClick: () => sketchTool(clip) },
      ] },
      ids.length > 1 && clip.kind !== 'audio' && { label: 'Rig limb…', onClick: pickRig },
      ...(limbOf(comp, clip.id) ? [{ label: 'Limb', items: rigMenu(clip.id) }] : []),
      clip.kind !== 'audio' && { label: 'Puppet Pin tool', onClick: () => puppetTool(clip) },
      clip.kind !== 'audio' && { label: 'Paint on this layer', onClick: () => paintTool(clip) },
      !['audio', 'null', 'camera', 'light', 'adjustment', 'model'].includes(clip.kind) && { label: S().layerView?.clipId === clip.id ? 'Back to the composition view' : 'Open in the layer viewer (on its own, straight)', onClick: () => {
        S().select([clip.id]);
        S().setLayerView(S().layerView?.clipId === clip.id ? null : { clipId: clip.id });
      } },
      clip.paint?.strokes?.length > 0 && { label: `Clear paint (${clip.paint.strokes.length} strokes)`, onClick: () => commitComp(path, (cd) => clearPaint(cd, clip.id)) },
      clip.kind === 'video' && { label: 'Track & AI', items: trackMenu(ids) },
      clip.kind !== 'audio' && { label: 'New mask', shortcut: 'Ctrl+Shift+N', items: maskItems(clip) },
      clip.kind !== 'audio' && { label: 'Expression controls', items: CONTROL_TYPES.map(([type, label]) => ({ label, onClick: () => (commitComp(path, (cd) => addControl(cd, clip.id, type)), openGroup([clip.id], 'grp.controls')) })) },
      !['audio', 'camera', 'light', 'adjustment'].includes(clip.kind) && { label: 'Auto-orient', items: [[false, 'Off'], [true, 'Along its path'], ['camera', 'Towards the camera (3D layers)']].map(([v, label]) => ({
        label: `${(clip.orient || false) === v ? '✓  ' : '    '}${label}`,
        disabled: v === 'camera' && !clip.threeD && clip.kind !== 'model',
        onClick: () => commitComp(path, (cd) => cd.clips.filter((c) => ids.includes(c.id) && (v !== 'camera' || c.threeD || c.kind === 'model')).forEach((c) => { if (v) c.orient = v; else delete c.orient; })),
      })) },
      clip.kind === 'camera' && { label: 'Create orbit null', disabled: !!clip.parentId, onClick: () => {
        const r = commitComp(path, (cd) => orbitNull(cd, clip.id, t, W, H));
        if (r?.error) return S().notify(r.error, 'error');
        S().select([r.id]);
        reveal([r.id], ['ry'], true);
        S().notify('Turn the null’s Y Rotation to swing the camera around');
      } },
      clip.kind === 'camera' && { label: 'Stereo (3D glasses)', items: STEREO_MODES.map(([v, label]) => ({
        label: `${(clip.cam?.stereo || 'off') === v ? '✓  ' : '    '}${label}`,
        onClick: () => commitComp(path, (cd) => { const c = cd.clips.find((x) => x.id === clip.id); c.cam = { ...(c.cam || {}), stereo: v }; }),
      })) },
      clip.kind !== 'audio' && { label: `${clip.motionBlur ? '✓  ' : '    '}Motion blur`, onClick: () => toggleSwitch(clip, 'motionBlur') },
      { label: 'Add layer marker', shortcut: 'Num *', onClick: () => markLayers(ids) },
      { label: 'Pre-compose…', shortcut: 'Ctrl+Shift+C', onClick: doPrecompose },
      clip.kind !== 'audio' && { label: ids.length > 1 ? 'Put in a box (auto layout)' : 'Put in a box that fits', onClick: () => boxAround(ids) },
      { label: 'Split layer', shortcut: 'Ctrl+Shift+D', onClick: () => commitComp(path, (cd) => splitLayers(cd, t, ids)) },
      { label: ids.some((id) => comp.clips.find((c) => c.id === id)?.kind === 'compound') ? 'Duplicate (shares the pre-comp)' : 'Duplicate', shortcut: 'Ctrl+D', onClick: () => duplicate(ids) },
      ids.some((id) => comp.clips.find((c) => c.id === id)?.kind === 'compound') && { label: 'Duplicate as new pre-comp (a separate copy)', onClick: () => duplicateUnique(ids) },
      '-',
      { label: 'Arrange', items: [
        { label: 'Bring to front', shortcut: 'Ctrl+Alt+Shift+↑', onClick: () => moveInStack('top', ids) },
        { label: 'Bring forward', shortcut: 'Ctrl+Alt+↑', onClick: () => moveInStack('up', ids) },
        { label: 'Send backward', shortcut: 'Ctrl+Alt+↓', onClick: () => moveInStack('down', ids) },
        { label: 'Send to back', shortcut: 'Ctrl+Alt+Shift+↓', onClick: () => moveInStack('bottom', ids) },
      ] },
      '-',
      { label: clip.guide ? 'Guide layer ✓' : 'Guide layer', onClick: () => toggleSwitch(clip, 'guide') },
      { label: 'Label colour', swatches: LABEL_COLORS, value: clip.label ?? null, onPick: (c) => commitComp(path, (cd) => ids.forEach((id) => (cd.clips.find((x) => x.id === id).label = c))) },
      '-',
      { label: 'Delete', shortcut: 'Del', danger: true, onClick: () => deleteLayers(ids) },
    ]);
  };

  const newMask = (clip, kind) => {
    if (kind === 'pen') {
      seekComp(Math.max(compTime(), clip.start));
      S().setCanvasTool({ type: 'pen', mode: 'layerMask', clipId: clip.id });
      return S().notify('Click in the viewer to place mask points, drag to curve them. Enter finishes.');
    }
    const maskId = commitComp(path, (cd) => addMask(cd, clip.id, maskShape(kind)));
    if (!maskId) return;
    if (open[clip.id] === 'all') openGroup([clip.id], 'grp.masks', `mask.${maskId}`);
    else reveal([clip.id], [`mask.${maskId}.path`], true);
    S().select([clip.id]);
    S().setActiveMask({ clipId: clip.id, maskId });
  };
  // the "+ Add" menus of the Masks and Contents groups, also in the layer's menu
  const maskItems = (clip) => [
    { label: 'Rectangle', onClick: () => newMask(clip, 'rect') },
    { label: 'Ellipse', onClick: () => newMask(clip, 'ellipse') },
    { label: 'Pen (draw in the viewer)…', onClick: () => newMask(clip, 'pen') },
  ];
  const contentsItems = (clip) => (hasItems(clip.shape)
    ? ADDABLE().map(([what, label]) => ({ label, onClick: () => (commitComp(path, (cd) => addItem(cd.clips.find((c) => c.id === clip.id), newItem(what))), openGroup([clip.id], 'grp.contents')) }))
    : SHAPE_OPERATORS.map((o) => ({
      label: `${clip.shape?.[o.id] ? '✓  ' : '    '}${o.label}`,
      onClick: () => {
        commitComp(path, (cd) => setShapeOp(cd, clip.id, o.id, !clip.shape?.[o.id]));
        if (clip.shape?.[o.id]) return; // taken off
        if (open[clip.id] === 'all') openGroup([clip.id], 'grp.contents', `op.${o.label}`);
        else reveal([clip.id], SHAPE_OP_PROPS[o.id].map((p) => p.id), true);
      },
    })));

  /** Effect ▸ group ▸ effect, for the given layers (only the effects that fit them). */
  const applyEffect = (ids, type) => {
    if (!ids.length) return S().notify('Select the layers to add the effect to');
    const added = commitComp(path, (cd) => addEffect(cd, ids, type));
    if (!added?.length) return S().notify(GFX_BY_TYPE[type]?.audio ? 'Audio effects go on audio or video layers' : 'That effect needs a layer with a picture');
    showEffects(ids, added.map((e) => `gfx.${e}`));
  };
  /** Show the layers' effects: the ones just added (their group ids) open, the others closed to their names. */
  const showEffects = (ids, fresh) => {
    const slim = ids.filter((id) => open[id] !== 'all');
    if (slim.length) reveal(slim, [FX_GROUP]);
    setTwirl((t) => {
      const next = { ...t };
      for (const id of ids) {
        const pre = `${open[id] === 'all' ? '' : '~'}${id}:`;
        const c = comp.clips.find((x) => x.id === id);
        next[pre + FX_GROUP] = true;
        for (const g of [...(c?.gfx || []).map((e) => `gfx.${e.id}`), ...(c?.effects || []).map((e) => `fxhead.${e.id}`)]) next[pre + g] = false;
        for (const g of fresh) next[pre + g] = true;
      }
      return next;
    });
  };
  const effectMenu = (ids) => {
    const clips = ids.map((id) => comp.clips.find((c) => c.id === id)).filter(Boolean);
    const fits = (d) => !clips.length || clips.some((c) => effectFits(c, d.type));
    return GFX_GROUPS.map((g) => {
      const list = GFX.filter((d) => d.group === g && fits(d));
      return list.length && { label: shownName(g), items: list.map((d) => ({ label: shownName(d.name), onClick: () => applyEffect(ids, d.type) })) };
    }).filter(Boolean);
  };
  // the effects library (Effects & Presets), for the selected layers
  const effectBrowser = (e, ids) => {
    if (!ids.length) return S().notify('Select the layers to add an effect to');
    // a real popover, not a context menu: the menu's row styles would bend the library's tiles and chips
    openPopover(e, (close) => <EffectsLibrary popover ids={ids} path={path} onClose={close} onGfx={(type) => applyEffect(ids, type)} onApplied={(r) => {
      // a colour look is not an effect of the layer: nothing to open
      const fresh = [...r.added, ...(r.existing ? [r.existing] : [])].map(([, sec]) => sec).filter((sec) => sec?.startsWith('fx:')).map((sec) => `fxhead.${sec.slice(3)}`);
      if (fresh.length) showEffects(ids, fresh);
      else if (r.preset) openGroup(ids, FX_GROUP);
    }} />, { label: 'Effects & Presets' });
  };

  /** RAM preview (Numpad 0): render from the playhead, then play it in real time; again to stop. */
  const ramPreview = () => (comp.root ? renderTimeline(getPlayer()) : playback.toggle()); // frames are cached for the project only: just play a pre-comp

  const { trackMenu, owner, expose, essentialsMenu, saveTemplate, insertTemplate, sources, dataMenu, audioKeys } = makeCompTools({ doc, comp, path, fps, W, H, openGroup, compTime });

  // ---- Puppet pins and paint: tools in the viewer ----
  const puppetTool = (clip) => {
    const effectId = commitComp(path, (cd) => ensurePuppet(cd, clip.id));
    S().select([clip.id]);
    seekComp(Math.max(compTime(), clip.start));
    S().setCanvasTool({ type: 'puppet', clipId: clip.id, effectId });
    S().notify('Click on the layer to add pins (at least 2), drag a pin to bend it (keyframed at the playhead). Alt+click removes a pin. Esc when done.');
  };
  const paintTool = (clip) => {
    S().select([clip.id]);
    seekComp(Math.max(compTime(), clip.start));
    S().setCanvasTool({ type: 'paint', clipId: clip.id, brush: { tool: 'brush', color: '#ff3b30', size: 24, opacity: 1, writeOn: 0, single: false } });
  };
  // Motion Sketch: the comp plays while you drag the layer in the viewer; its path becomes keyframes
  const sketchTool = (clip) => {
    S().select([clip.id]);
    seekComp(Math.max(compTime(), clip.start));
    S().setCanvasTool({ type: 'sketch', clipId: clip.id });
    S().notify('Motion Sketch: press on the viewer and drag. The comp plays while you hold the button and the layer follows; let go to stop. Esc when done.');
  };
  const brush = canvasTool?.type === 'paint' ? canvasTool.brush || {} : null;
  const setBrush = (changes) => S().setCanvasTool({ ...S().canvasTool, brush: { ...S().canvasTool.brush, ...changes } });

  const toggleRemap = (clip) => {
    const on = !clip.keyframes?.remap?.length;
    commitComp(path, (cd) => setTimeRemap(cd, clip.id, on));
    if (on) reveal([clip.id], ['remap'], true);
  };

  const rename = async (clip) => {
    if (clip.kind === 'compound') return edit.renameComp(clip.compId);
    const name = await askText({ title: 'Rename layer', label: 'Layer name', value: clip.name || '', confirmLabel: 'Rename' });
    if (name != null) commitComp(path, (cd) => (cd.clips.find((x) => x.id === clip.id).name = name));
  };

  const toggleSwitch = (clip, key) => {
    const ids = S().selection.includes(clip.id) ? selLayers() : [clip.id];
    const value = !switchOn(clip, comp.tracks.find((t) => t.id === clip.trackId), key);
    commitComp(path, (cd) => setSwitch(cd, ids, key, value));
  };

  // ---- keyboard (After Effects shortcuts; Space, arrows, undo... stay with Basic mode's handler) ---
  useCompKeys({ comp, path, fps, layers, mediaOf, setGraph, setRqOpen, keySelRef, selLayers, selectedOrAll, compTime, seekComp, reveal, revealAnimated, revealModified, revealEffects, doPrecompose, deleteLayers, deleteKeys, assistKeys, copyKeys, canPasteKeys, pasteKeys, moveInStack, duplicate, newMask, ramPreview, toggleRemap, markLayers });

  const onWheel = (e) => {
    if (e.ctrlKey || e.altKey) {
      e.preventDefault();
      const px = laneX(e);
      const at = tOf(px);
      const zoom = Math.max(1, Math.min(400, view.zoom * (e.deltaY < 0 ? 1.2 : 1 / 1.2)));
      const nspan = comp.duration / zoom;
      setView({ zoom, start: Math.max(0, at - (px / laneW) * nspan) });
    } else if (e.shiftKey) {
      e.preventDefault();
      setView((v) => ({ ...v, start: Math.max(0, Math.min(comp.duration - span, viewStart + (e.deltaY / laneW) * span)) }));
    }
  };
  // ctrl + wheel must not zoom the page
  useEffect(() => {
    const el = bodyRef.current?.closest('.ae-tl');
    if (!el) return undefined;
    const stop = (e) => (e.ctrlKey || e.altKey) && e.preventDefault();
    el.addEventListener('wheel', stop, { passive: false });
    return () => el.removeEventListener('wheel', stop);
  }, []);

  // expressions read the layers of the composition on screen
  setExprScope({ clips: comp.clips, tracks: comp.tracks, W, H, fps, data: doc.dataSources || [], comps: doc.comps || [], markers: path.length ? [] : doc.markers || [], measure: (c, lt) => layerSize(c, lt, doc), sample: (...a) => getPlayer()?.compositor.sampleLayer(doc, comp.clips, comp.tracks, { width: W, height: H }, { preview: true }, ...a) || null });

  /** Keyframe Assistant items for one property row. */
  const assistantItems = (clip, prop) => {
    const animated = prop.keys.some((k) => clip.keyframes?.[k]?.length > 1);
    const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
    const u = units(prop.keys[0], { W, H, fps, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H }, prop);
    const raw = (d) => Math.abs(u.from(d) - u.from(0));
    return [
      { label: 'Convert Expression to Keyframes', disabled: !clip.expr?.[prop.id], onClick: () => commitComp(path, (cd) => expressionToKeyframes(cd, clip.id, prop.id, prop.keys, fps)) },
      { label: 'Time-Reverse Keyframes', disabled: !animated, onClick: () => {
        const picked = keySelRef.current.filter((k) => k.id === clip.id && k.prop === prop.id).map((k) => k.t);
        commitComp(path, (cd) => timeReverse(cd, clip.id, Object.fromEntries(prop.keys.map((k) => [k, picked]))));
      } },
      { label: 'Wiggler…', onClick: async () => {
        const f = Number(await askText({ title: 'Wiggler', label: 'Frequency (wiggles per second)', value: '5' }));
        if (!(f > 0)) return;
        const m = Number(await askText({ title: 'Wiggler', label: `Magnitude (${u.suffix?.trim() || 'units'})`, value: '20' }));
        if (!(m > 0)) return;
        commitComp(path, (cd) => wiggler(cd, clip.id, prop.keys, f, raw(m), Date.now() % 1000));
      } },
      { label: 'Smoother…', disabled: !animated, onClick: async () => {
        const tol = Number(await askText({ title: 'Smoother', label: `Tolerance (${u.suffix?.trim() || 'units'}): keyframes closer than this to the line are dropped`, value: '1' }));
        if (!(tol >= 0)) return;
        const n = commitComp(path, (cd) => smoother(cd, clip.id, prop.keys, raw(tol)));
        S().notify(`Smoother removed ${n || 0} keyframes`);
      } },
      prop.id === 'scale' && { label: 'Exponential Scale', disabled: !animated, onClick: () => {
        const picked = keySelRef.current.filter((k) => k.id === clip.id && k.prop === prop.id).map((k) => k.t);
        const n = commitComp(path, (cd) => exponentialScale(cd, clip.id, prop.keys, fps, picked.length > 1 ? picked : []));
        S().notify(n ? `Exponential Scale: ${n} keyframes in between` : 'Exponential Scale needs two scale keyframes with different values');
      } },
    ];
  };

  /** The items of a Dropdown Menu control, typed as a list. */
  const editItems = async (clip, control) => {
    const text = await askText({ title: 'Dropdown items', label: 'Items, separated by commas', value: (control.items || []).join(', ') });
    if (text && commitComp(path, (cd) => setDropdownItems(cd, clip.id, control.id, text.split(','))) === false) S().notify('A dropdown needs at least one item', 'error');
  };

  const propMenu = (e, clip, prop) => {
    const has = !!clip.expr?.[prop.id];
    openMenu(e, [
      !prop.hold && !prop.static && { label: 'Show in Graph Editor', onClick: () => (setGraph(true), setGraphSel({ id: clip.id, prop: prop.id })) },
      !prop.hold && !prop.static && '-',
      prop.keys.length > 0 && !prop.path && !prop.hold && { label: 'Keyframe Assistant', items: assistantItems(clip, prop) },
      prop.keys.length > 1 && !prop.path && !prop.paint && {
        label: `${clip.sepDims?.[prop.id] ? '✓  ' : ''}Separate Dimensions`,
        onClick: () => commitComp(path, (cd) => {
          const c = cd.clips.find((x) => x.id === clip.id);
          c.sepDims = { ...(c.sepDims || {}), [prop.id]: !c.sepDims?.[prop.id] };
        }),
      },
      owner && prop.keys.length === 1 && !prop.path && !prop.hold && { label: 'Add to Customize', onClick: () => expose(clip, 'number', prop.keys[0], `${clip.name || clip.kind} ${prop.label}`) },
      !prop.static && { label: has ? 'Remove expression' : 'Add expression', shortcut: 'Alt+click ⏱', disabled: !has && prop.param?.type === 'point', onClick: () => commitComp(path, (cd) => setExpression(cd, clip.id, prop.id, has ? null : {})) },
      has && { label: clip.expr[prop.id].on === false ? 'Turn expression on' : 'Turn expression off', onClick: () => commitComp(path, (cd) => setExpression(cd, clip.id, prop.id, { on: clip.expr[prop.id].on === false })) },
      prop.control && !prop.static && '-',
      prop.control?.type === 'dropdown' && { label: 'Edit items…', onClick: () => editItems(clip, prop.control) },
      prop.control && { label: 'Rename control…', onClick: async () => {
        const name = await askText({ title: 'Rename control', label: 'Name', value: prop.control.name });
        if (name) commitComp(path, (cd) => (cd.clips.find((x) => x.id === clip.id).controls.find((x) => x.id === prop.control.id).name = name));
      } },
      prop.control && { label: 'Delete control', danger: true, onClick: () => commitComp(path, (cd) => removeControl(cd, clip.id, prop.control.id)) },
      prop.mask && '-',
      prop.mask && { label: 'Edit this mask in the viewer', onClick: () => S().setActiveMask({ clipId: clip.id, maskId: prop.mask.id }) },
      prop.mask && clip.kind === 'video' && { label: 'Track this mask (from the playhead)', items: trackMaskItems(clip, prop.mask) },
      prop.mask && { label: 'Rename mask…', onClick: async () => {
        const name = await askText({ title: 'Rename mask', label: 'Name', value: prop.mask.name });
        if (name) commitComp(path, (cd) => setMaskField(cd, clip.id, prop.mask.id, { name }));
      } },
      prop.mask && { label: 'Delete mask', danger: true, onClick: () => commitComp(path, (cd) => removeMask(cd, clip.id, prop.mask.id)) },
      SHAPE_GROUPS.has(prop.group) && '-',
      SHAPE_GROUPS.has(prop.group) && { label: `Remove ${prop.group}`, danger: true, onClick: () => commitComp(path, (cd) => setShapeOp(cd, clip.id, SHAPE_GROUPS.get(prop.group), false)) },
    ]);
  };

  const ctx = {
    comp, path, W, H, fps, xOf, pps, outlineW, layers, selection, keySel, open, setOpen,
    onBarDown, onKeyDownDiamond, keyMenu, startWhip, startReorder, layerMenu, toggleSwitch, openComp, rename,
    setKeySel, seekComp, linkParent, propMenu, editItems, markerMenu, onMarkerDown, graphSel, setGraphSel,
    revealProp: (id, propId) => reveal([id], [propId], true),
    toggleGroup, openWhole, contentsItems, maskItems, effectBrowser, drop,
    soloed: !!soloTest(comp.tracks, comp.clips),
  };
  // nothing picked yet: the first animated property of the selected layer
  let pick = graphSel && comp.clips.find((c) => c.id === graphSel.id) ? graphSel : null;
  if (!pick && graph) {
    const c = comp.clips.find((x) => x.id === compSel[compSel.length - 1]);
    const p = c && propsFor(c, mediaOf(c.mediaId)).find((x) => !x.path && !x.hold && x.keys.some((k) => c.keyframes?.[k]?.length));
    if (p) pick = { id: c.id, prop: p.id };
  }
  const graphClip = pick && comp.clips.find((c) => c.id === pick.id);
  const graphProp = graphClip && propsFor(graphClip, mediaOf(graphClip.mediaId)).find((p) => p.id === pick.prop && !p.path && !p.hold);
  const graphBox = graphClip?.box || { x: 0, y: 0, w: 1, h: 1 };
  const graphFrame = { W, H, fps, rx: (graphBox.x + graphBox.w / 2) * W, ry: (graphBox.y + graphBox.h / 2) * H };

  const ram = useRamPreview();
  const step = tickStep(pps, fps);
  const ticks = [];
  for (let t = Math.ceil(viewStart / step) * step; t <= viewStart + span + 1e-6; t += step) ticks.push(t);
  const wa = comp.holder.workArea || null;

  return (
    <div className="ae-tl" ref={rootRef} onWheel={onWheel} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDropMedia} data-compact={compact || undefined} data-touch={mobile || undefined} data-switches={switches || undefined}>
      <CompToolbar {...{ doc, view3d, canvasTool, trackPick, comp, path, fps, hideShy, setHideShy, query, setQuery, view, zoomTo, setDialog, graph, setGraph, graphMode, setGraphMode, setScriptsOpen, setRqOpen, compSel, selLayers, compTime, addLayer, doPrecompose, effectBrowser, ramPreview, trackMenu, owner, essentialsMenu, insertTemplate, sources, dataMenu, brush, setBrush, ram, wa }} />

      <div className="ae-head">
        <div className="ae-cols" style={{ width: outlineW }}>
          <span title="Video / Solo / Lock" className="ae-col-sw"><Eye className="w-3 h-3" /><Headphones className="w-3 h-3 opacity-0" /><Lock className="w-3 h-3" /></span>
          <span className="ae-col-num">#</span>
          <span className="ae-col-name">
            <span className="truncate">Layer name</span>
            {!compact && (
              <button type="button" className="ae-swtoggle" aria-pressed={switches} onClick={toggleSwitches}
                aria-label={switches ? 'Hide switches and modes' : 'Show switches and modes'}
                title={switches ? 'Switches / Modes: hide the layer switches, blend modes and track mattes' : 'Switches / Modes: show the layer switches (solo, shy, effects, motion blur, 3D), blend modes and track mattes'}>
                <Columns3 className="w-3 h-3" />
              </button>
            )}
          </span>
          <span className="ae-col-sw2" title="Shy / Effects / Motion blur / 3D layer"><Ghost className="w-3 h-3" /><Sparkles className="w-3 h-3" /><Wind className="w-3 h-3" /><Box className="w-3 h-3" /></span>
          <span className="ae-col-mode">Mode</span>
          <span className="ae-col-mat">TrkMat</span>
          <span className="ae-col-parent">Parent &amp; Link</span>
          <OutlineResizer width={outlineW} extra={hiddenW} />
        </div>
        <div ref={laneRef} className="ae-ruler" onPointerDown={onRulerDown}>
          {ticks.map((t) => (
            <span key={t.toFixed(5)} className="ae-tick" style={{ left: xOf(t) }}>{formatTime(t, fps, step < 1)}</span>
          ))}
          {(comp.holder.markers || []).map((m) => (
            <span key={m.id} className="ae-marker" style={{ left: xOf(m.time), color: m.color }} title={m.label} onPointerDown={(e) => { e.stopPropagation(); seekComp(m.time); }} />
          ))}
          {(
            <div className="ae-wa" data-set={!!wa || undefined} style={{ left: xOf(wa?.start ?? 0), width: Math.max(4, ((wa?.end ?? comp.duration) - (wa?.start ?? 0)) * pps) }} onPointerDown={(e) => onWorkAreaDown(e, 'move')} title="Work area (B / N): previews play only this part">
              <span className="ae-wa-h start" onPointerDown={(e) => onWorkAreaDown(e, 'start')} />
              <span className="ae-wa-h end" onPointerDown={(e) => onWorkAreaDown(e, 'end')} />
            </div>
          )}
          {/* render bar: green rendered (RAM preview), red / yellow needs rendering, grey plays live */}
          {comp.root && <RenderBar xOf={xOf} />}
          {comp.root && <RulerMarks x={xOf} />}
          <CtiHead comp={comp} xOf={xOf} />
        </div>
      </div>

      <div className="ae-bodywrap">
      <div className="ae-body st-scroll" ref={bodyRef} onPointerDown={(e) => {
        const t = e.target;
        const empty = t === e.currentTarget || t.classList.contains('ae-rows');
        // a property row's keyframe lane, outside any keyframe
        const lane = t.classList.contains('ae-lane') && !!t.closest('.ae-row.prop');
        if (!empty && !lane) return;
        // touch: a swipe scrolls, a tap clears
        if (e.button !== 0 || e.pointerType === 'touch') {
          if (empty && e.button === 0) (S().select([]), setKeySel([]));
          return;
        }
        startMarquee(e, empty);
      }}>
        <div className="ae-rows" ref={rowsRef}>
          {rows.map((r) => (r.type === 'layer'
            ? <LayerRow key={r.layer.clip.id} row={r} ctx={ctx} />
            : r.type === 'group' ? <GroupRow key={`${r.layer.clip.id}:${r.group.id}:group`} row={r} ctx={ctx} />
            : r.type === 'expr' ? <ExprRow key={`${r.layer.clip.id}:${r.prop.id}:expr`} clip={r.layer.clip} prop={r.prop} depth={r.depth} ctx={ctx} />
            : <PropRow key={`${r.layer.clip.id}:${r.prop.id}`} clip={r.layer.clip} prop={r.prop} name={r.name} depth={r.depth} ctx={ctx} />))}
          {!rows.length && (
            <div className="ae-empty">
              {layers.length ? 'No layer matches the search.' : 'This composition has no layers yet. Add one with + Layer, or drop media from the Media panel.'}
            </div>
          )}
          <Cti comp={comp} xOf={xOf} left={outlineW} />
          {drop && <div className="ae-drop" style={{ top: drop.y }} />}
          {marquee && <div className="ae-marquee" style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }} />}
        </div>
      </div>
      {graph && (
        <div className="ae-graph-wrap" style={{ left: outlineW }}>
          <GraphEditor clip={graphClip} prop={graphProp} unitsOf={(k) => units(k, graphFrame, graphProp)} path={path} comp={comp} xOf={xOf} tOf={tOf} laneW={laneW} fps={fps} mode={graphMode} keySel={keySel} setKeySel={setKeySel} seekComp={seekComp} />
        </div>
      )}
      </div>
      {view.zoom > 1.001 && (
        <input type="range" className="st-range ae-hscroll" style={{ marginLeft: outlineW }} min={0} max={Math.max(0, comp.duration - span)} step={span / 200} value={viewStart} onChange={(e) => setView((v) => ({ ...v, start: Number(e.target.value) }))} aria-label="Scroll the timeline" />
      )}
      {rqOpen && <RenderQueue onClose={() => setRqOpen(false)} />}
      {kvOpen && (() => {
        const c = comp.clips.find((x) => x.id === kvOpen.clipId);
        const p = c && propsFor(c, mediaOf(c.mediaId)).find((x) => x.id === kvOpen.propId);
        if (!p) return null;
        const box = c.box || { x: 0, y: 0, w: 1, h: 1 };
        const frame = { W, H, fps, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H };
        return <KeyVelocityDialog clip={c} prop={p} t={kvOpen.t} path={path} unitsOf={(k) => units(k, frame, p)} onClose={() => setKvOpen(null)} />;
      })()}
      {dialog === 'settings' && <CompSettingsDialog onClose={() => setDialog(null)} />}
      {dialog === 'flow' && <FlowchartDialog onClose={() => setDialog(null)} />}
      {scriptsOpen && <ScriptPanel onClose={() => setScriptsOpen(false)} />}
      {whip && (
        <svg className="ae-whip" aria-hidden="true">
          <line x1={whip.x0} y1={whip.y0} x2={whip.x} y2={whip.y} />
          <circle cx={whip.x} cy={whip.y} r="4" />
        </svg>
      )}
    </div>
  );
}
