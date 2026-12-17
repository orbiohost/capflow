'use client';

/*
 * Advanced mode timeline, After Effects style: one row per layer, top layer first, with its
 * switches, blend mode, track matte and parent, and twirl-down property rows with keyframes.
 * It edits the same project Basic mode does (see comp.js).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, ChevronLeft, ChevronRight, Diamond, Eye, EyeOff, Film, Ghost, Headphones, Image as ImageIcon, Layers2, Link2,
  Lock, LockOpen, Magnet, Music, Plus, Search, Shapes, Sparkles, SquareStack, Timer, Type, X, ZoomIn, ZoomOut, Frame, Crosshair,
  Equal, LineChart, Wind, CircleAlert, Zap, Box, Orbit, Move, ArrowUpDown, Camera, Lightbulb, SlidersHorizontal, Database, Terminal, Brush, Eraser, Stamp,
  Gauge, TrendingUp, TimerReset, ArrowLeft,
} from 'lucide-react';
import { CAMERA_DEFAULTS, LIGHT_DEFAULTS, MATERIAL_DEFAULTS, EXTRUDE_DEFAULTS } from '../engine/three/scene3d';
import { buildRamPreview, cacheSettings, cancelRamPreview, clearRamPreview, sameContent, setCacheSettings, useRamPreview } from '../engine/ramPreview';
import { cacheSize } from '../engine/autoCache';
import { RenderBar } from '../components/CacheSettings';
import { getPlayer } from '../engine/player';
import { EXPRESSION_PRESETS, checkExpression, exprError, setExprScope } from '../engine/expressions';
import { GraphEditor } from './GraphEditor';
import { RenderQueue } from './RenderQueue';
import { KeyVelocityDialog } from './KeyVelocity';
import { ScriptPanel } from './ScriptPanel';
import { queueItemFor, useRenderQueue } from './renderQueue';
import { faceTrack, rotoBrushLayer, trackCornerPin, trackMask, trackMotion, warpStabilize } from './tracking';
import { contentAwareFill } from './fillLayer';
import { cameraTrack, createAtTrackPoints } from './camtrack';
import { audioToKeyframes, expressionToKeyframes, levelsOf, sequenceLayers, smoother, timeReverse, wiggler } from './assistants';
import { renderMix } from '../engine/audio';
import { addEssential, clipFromTemplate, essentialsOf, exposable, templateFrom } from './essentials';
import { useStudio, mediaResolver } from '../store';
import { editTextOnCanvas } from '../actions';
import * as ops from '../ops';
import { clipEnd, formatTime, frameSize, setBaseValue, valueAt } from '../model';
import { BLEND_MODES, EFFECTS } from '../engine/catalog';
import { askChoice, askConfirm, askText, openMenu, pickFiles } from '../components/ui';
import { buildBarChart, columnsOf, readDataFile } from './data';
import { exprText } from '../engine/expressions';
import { KIND_COLORS, LABEL_COLORS } from '../components/Timeline';
import { KeyframeIcon } from '../components/inspector/keyframes/KeyframeIcon';
import { applyAssist, sideKind } from '../components/inspector/keyframes/ease';
import {
  MATTE_MODES, NEW_LAYERS, commitComp, compAt, isPinned, layerOrder, layersOf, moveLayers, mutateComp, newLayer, precompose,
  restack, setMatte, setParent, setWorkArea, splitLayers, toCompTime, toProjectTime, toggleKeyAt, toggleStopwatch, trimLayer,
  CONTROL_TYPES, addControl, removeControl, setExpression, setShapeOp, setTimeRemap, placeOnTop,
  addMask, maskShape, removeMask, setMaskField, ensurePuppet, clearPaint,
  addEffect, duplicateEffect, effectFits, moveEffect, removeEffect, resetEffect, setEffect, LIGHT_TYPES,
} from './comp';
import { CurveEditor } from './CurveEditor';
import { PaintButton } from '../ui-kit/paint';
import { toggleAnchorTool } from './AnchorAligner';
import { EffectBrowser } from './EffectBrowser';
import { GFX, GFX_BY_TYPE, GFX_GROUPS, isAnimatable, paramKeys, puppetPins } from '../engine/gfx/effects';
import { PIN_TYPES } from '../engine/gfx/puppet';
import { MASK_MODES } from '../model';
import './advanced.css';

const S = useStudio.getState;
const near = (a, b) => Math.abs(a - b) < 1e-4;

// the Transform group, with the After Effects shortcut that reveals each property
const TRANSFORM = [
  { id: 'anchor', label: 'Anchor Point', keys: ['ax', 'ay'], short: 'KeyA' },
  { id: 'position', label: 'Position', keys: ['x', 'y'], short: 'KeyP' },
  { id: 'scale', label: 'Scale', keys: ['scale'], short: 'KeyS' },
  { id: 'rotation', label: 'Rotation', keys: ['rotation'], short: 'KeyR' },
  { id: 'opacity', label: 'Opacity', keys: ['opacity'], short: 'KeyT' },
];
const VOLUME = { id: 'volume', label: 'Audio Levels', keys: ['volume'] };
// UU (two U presses close together): modified properties instead of animated ones
let lastU = 0;
// what "modified" compares with: the defaults of the Transform and audio properties
const DEFAULTS = { x: 0, y: 0, z: 0, ax: 0, ay: 0, scale: 1, rotation: 0, rx: 0, ry: 0, opacity: 1, volume: 1 };

// 3D layers (the 3D switch): Position gets Z, and X / Y rotations join Z
const POS3 = { id: 'position', label: 'Position', keys: ['x', 'y', 'z'], short: 'KeyP' };
const ROT3 = [
  { id: 'rx', label: 'X Rotation', keys: ['rx'] },
  { id: 'ry', label: 'Y Rotation', keys: ['ry'] },
  { id: 'rotation', label: 'Z Rotation', keys: ['rotation'], short: 'KeyR' },
];
const TRANSFORM3 = [TRANSFORM[0], POS3, TRANSFORM[2], ...ROT3, TRANSFORM[4]];
/** A setting kept on the clip (clip[obj][key]) that isn't keyframed: shown as a checkbox / menu / value. */
const field = (obj, key, label, type, defaults, extra = {}) => ({ id: `${obj}.${key}:f`, label, keys: [], static: true, field: { obj, key, type, defaults, label, ...extra }, group: '3D' });
const POI = { id: 'poi', label: 'Point of Interest', keys: ['cam.poiX', 'cam.poiY', 'cam.poiZ'] };

function cameraProps(clip) {
  const o = { ...CAMERA_DEFAULTS, ...(clip.cam || {}) };
  return [
    field('cam', 'twoNode', 'Two-Node (aims at its point of interest)', 'checkbox', CAMERA_DEFAULTS),
    ...(o.twoNode ? [POI] : []),
    POS3,
    ...ROT3,
    { id: 'cam.zoom', label: 'Zoom', keys: ['cam.zoom'] },
    field('cam', 'dof', 'Depth of Field', 'checkbox', CAMERA_DEFAULTS),
    ...(o.dof ? [
      { id: 'cam.focus', label: 'Focus Distance', keys: ['cam.focus'] },
      { id: 'cam.aperture', label: 'Aperture', keys: ['cam.aperture'] },
      { id: 'cam.blur', label: 'Blur Level', keys: ['cam.blur'] },
    ] : []),
  ];
}

function lightProps(clip) {
  const o = { ...LIGHT_DEFAULTS, ...(clip.light || {}) };
  const aimed = o.type === 'spot' || o.type === 'parallel';
  return [
    field('light', 'type', 'Light Type', 'select', LIGHT_DEFAULTS, { options: LIGHT_TYPES }),
    ...(aimed ? [POI] : []),
    ...(o.type !== 'ambient' ? [POS3] : []),
    { id: 'light.intensity', label: 'Intensity', keys: ['light.intensity'] },
    field('light', 'color', 'Color', 'color', LIGHT_DEFAULTS),
    ...(o.type === 'spot' ? [{ id: 'light.cone', label: 'Cone Angle', keys: ['light.cone'] }, { id: 'light.feather', label: 'Cone Feather', keys: ['light.feather'] }] : []),
    ...(o.type !== 'ambient' ? [
      field('light', 'shadows', 'Casts Shadows', 'checkbox', LIGHT_DEFAULTS),
      field('light', 'darkness', 'Shadow Darkness (%)', 'value', LIGHT_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
      field('light', 'diffusion', 'Shadow Diffusion (px)', 'value', LIGHT_DEFAULTS, { min: 0, max: 200, step: 0.5 }),
    ] : []),
  ];
}

const materialProps = (clip) => [
  ...(clip.kind !== 'model' ? [
    { id: 'ex.depth', label: 'Extrusion Depth', keys: ['ex.depth'], group: '3D' },
    field('extrude', 'bevel', 'Bevel Depth (px)', 'value', EXTRUDE_DEFAULTS, { min: 0, max: 100, step: 0.25 }),
    field('extrude', 'sideColor', 'Side Color', 'color', EXTRUDE_DEFAULTS),
  ] : [field('model', 'shadowCatcher', 'Shadow Catcher (ground plane)', 'checkbox', { shadowCatcher: 0 })]),
  field('material', 'castsShadows', 'Casts Shadows', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'acceptsShadows', 'Accepts Shadows', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'acceptsLights', 'Accepts Lights', 'checkbox', MATERIAL_DEFAULTS),
  field('material', 'diffuse', 'Diffuse (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  field('material', 'specular', 'Specular Intensity (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
  field('material', 'shininess', 'Specular Shininess (%)', 'value', MATERIAL_DEFAULTS, { min: 0, max: 100, step: 0.5 }),
];
const REMAP = { id: 'remap', label: 'Time Remap', keys: ['remap'] };
// colours and gradients: keyframed like any property, edited with the paint picker
const paintProp = (key, label) => ({ id: key, label, keys: [key], paint: true });
const PAINTS = {
  shape: (c) => [paintProp('shape.fill', 'Fill'), ...(c.shape?.strokeWidth > 0 ? [paintProp('shape.stroke', 'Stroke')] : [])],
  text: (c) => [paintProp('text.color', 'Fill Color'), ...(c.text?.strokeWidth > 0 ? [paintProp('text.strokeColor', 'Stroke Color')] : []), ...(c.text?.background ? [paintProp('text.bgColor', 'Background')] : [])],
  color: () => [paintProp('fill', 'Color')],
};
const SHAPE_SIZE = { id: 'shape.size', label: 'Size', keys: ['shape.w', 'shape.h'] };
// the text itself: not keyframed here, but it can take an expression (data, counters)
const SOURCE_TEXT = { id: 'text', label: 'Source Text', keys: [], sourceText: true };
const TRIM = [
  { id: 'shape.trimStart', label: 'Trim · Start', keys: ['shape.trimStart'], group: 'Trim Paths' },
  { id: 'shape.trimEnd', label: 'Trim · End', keys: ['shape.trimEnd'], group: 'Trim Paths' },
  { id: 'shape.trimOffset', label: 'Trim · Offset', keys: ['shape.trimOffset'], group: 'Trim Paths' },
];
const SHAPE_GROUPS = new Set(['Trim Paths', 'Repeater']);
const REPEATER = [
  { id: 'shape.repCopies', label: 'Repeat · Copies', keys: ['shape.repCopies'], group: 'Repeater' },
  { id: 'shape.repOffset', label: 'Repeat · Offset', keys: ['shape.repX', 'shape.repY'], group: 'Repeater' },
  { id: 'shape.repRot', label: 'Repeat · Rotation', keys: ['shape.repRot'], group: 'Repeater' },
  { id: 'shape.repScale', label: 'Repeat · Scale', keys: ['shape.repScale'], group: 'Repeater' },
  { id: 'shape.repOpacity', label: 'Repeat · End opacity', keys: ['shape.repOpacity'], group: 'Repeater' },
];
// properties that can be referenced from another expression with the pick whip
const EXPR_PATHS = { position: 'transform.position', anchor: 'transform.anchorPoint', scale: 'transform.scale', rotation: 'transform.rotation', opacity: 'transform.opacity' };

export function propsFor(clip, media) {
  if (clip.kind === 'camera') return cameraProps(clip);
  if (clip.kind === 'light') return lightProps(clip);
  const list = [];
  if (clip.keyframes?.remap?.length) list.push(REMAP);
  const audio = clip.kind === 'audio';
  // masks come first, as in After Effects
  for (const m of audio ? [] : clip.masks || []) {
    list.push(
      { id: `mask.${m.id}.path`, label: `${m.name} · Path`, keys: [`mask.${m.id}.path`], mask: m, path: true, group: 'Masks' },
      { id: `mask.${m.id}.feather`, label: `${m.name} · Feather`, keys: [`mask.${m.id}.feather`], mask: m, group: 'Masks' },
      { id: `mask.${m.id}.opacity`, label: `${m.name} · Opacity`, keys: [`mask.${m.id}.opacity`], mask: m, group: 'Masks' },
      { id: `mask.${m.id}.expansion`, label: `${m.name} · Expansion`, keys: [`mask.${m.id}.expansion`], mask: m, group: 'Masks' },
    );
  }
  // then effects (Effect Controls), top of the stack first, under one "Effects" group row
  const gfx = (clip.gfx || []).filter((e) => GFX_BY_TYPE[e.type]);
  const basic = audio ? [] : clip.effects || [];
  if (gfx.length + basic.length) list.push({ id: 'fx.group', label: 'Effects', keys: [], groupHeader: true, count: gfx.length + basic.length, group: 'Effects' });
  gfx.forEach((e, n) => {
    const def = GFX_BY_TYPE[e.type];
    list.push({ id: `gfx.${e.id}`, label: def.name, index: n + 1, keys: [], header: true, effect: e, def, group: 'Effects' });
    for (const p of def.params) {
      const keys = isAnimatable(p) ? paramKeys(p).map((k) => `gfx.${e.id}.${k}`) : [];
      list.push({ id: `gfx.${e.id}.${p.key}`, label: p.label, keys, param: p, effect: e, def, static: !keys.length, group: 'Effects', indent: true });
    }
    // Puppet pins, each a keyframed point
    if (def.puppet) {
      for (const i of puppetPins(e)) {
        const type = e.params[`type${i}`] || 'position';
        const name = `Pin ${i + 1} (${PIN_TYPES.find(([t]) => t === type)?.[1].split(' (')[0] || type})`;
        const row = (key, label, u, keys) => list.push({ id: `gfx.${e.id}.${key}${i}`, label: `${name} · ${label}`, keys: keys || [`gfx.${e.id}.${key}${i}`], param: { type: 'number', key: `${key}${i}` }, units: u, effect: e, def, group: 'Effects', indent: true, pin: i });
        if (type === 'position' || type === 'advanced') row('p', 'Position', PIN_UNITS.pos, [`gfx.${e.id}.p${i}X`, `gfx.${e.id}.p${i}Y`]);
        if (type === 'advanced' || type === 'bend') {
          row('rot', 'Rotation', PIN_UNITS.rot);
          row('scl', 'Scale', PIN_UNITS.pct);
        }
        if (type === 'starch') row('amt', 'Amount', PIN_UNITS.amt);
        if (type === 'overlap') row('amt', 'In Front', PIN_UNITS.front);
        if (type !== 'position') row('ext', 'Extent', PIN_UNITS.pos);
      }
    }
  });
  // the Basic mode effects (one amount each), after the stack
  for (const e of basic) {
    list.push({ id: `fx.${e.id}`, label: EFFECTS.find((x) => x.type === e.type)?.name || e.type, keys: [`fx.${e.id}`], basicFx: true, group: 'Effects', indent: true });
  }
  if (audio) return [...list, VOLUME];
  if (clip.kind === 'text') list.push(SOURCE_TEXT);
  const three = clip.threeD || clip.kind === 'model';
  list.push(...(three ? TRANSFORM3 : TRANSFORM));
  if (three) list.push(...materialProps(clip));
  if (clip.kind === 'shape') list.push(SHAPE_SIZE);
  if (PAINTS[clip.kind]) list.push(...PAINTS[clip.kind](clip));
  if (clip.kind === 'shape' && clip.shape?.trim) list.push(...TRIM);
  if (clip.kind === 'shape' && clip.shape?.repeat) list.push(...REPEATER);
  for (const c of clip.controls || []) {
    list.push({ id: `ctrl.${c.id}`, label: c.name, keys: c.type === 'point' ? [`ctrl.${c.id}.x`, `ctrl.${c.id}.y`] : [`ctrl.${c.id}`], control: c });
  }
  if (clip.kind === 'video' && media?.hasAudio !== false) list.push(VOLUME);
  return list;
}

/** How another expression refers to this property (pick whip), or null. */
function exprRef(clip, prop, sameLayer) {
  const path = EXPR_PATHS[prop.id] || (prop.control ? `effect("${prop.control.name}")()` : null);
  if (!path) return null;
  return sameLayer ? path : `thisComp.layer("${clip.name || clip.kind}").${path}`;
}

/** How a stored value shows in the timeline (After Effects units: pixels, %, degrees) and back. */
// Puppet pin values: positions and extents as a share of the layer, the rest as AE shows them
const PIN_UNITS = {
  pos: { to: (v) => v * 100, from: (d) => d / 100, step: 0.1, suffix: '%' },
  rot: { to: (v) => v, from: (d) => d, step: 0.5, suffix: '°' },
  pct: { to: (v) => v * 100, from: (d) => Math.max(0.01, d / 100), step: 0.5, suffix: '%' },
  amt: { to: (v) => v, from: (d) => Math.max(0, Math.min(100, d)), step: 0.5, suffix: '%' },
  front: { to: (v) => v, from: (d) => Math.max(-100, Math.min(100, d)), step: 0.5, suffix: '%' },
};

export function units(key, frame, prop) {
  if (prop?.units) return prop.units;
  const { W, H, rx, ry, fps = 30 } = frame;
  const raw = (step, suffix, lo = -Infinity, hi = Infinity) => ({ to: (v) => v, from: (d) => Math.max(lo, Math.min(hi, d)), step, suffix });
  if (key === 'remap') return raw(1 / fps, 's', 0);
  if (key === 'shape.w' || key === 'shape.h') return raw(1, ' px', 0);
  if (key === 'z' || key === 'ex.depth' || key.startsWith('cam.poi') || key === 'cam.zoom' || key === 'cam.focus' || key === 'cam.aperture') return raw(1, '', key === 'cam.zoom' || key === 'cam.focus' || key === 'ex.depth' || key === 'cam.aperture' ? 0 : -Infinity);
  if (key === 'rx' || key === 'ry' || key === 'light.cone') return raw(0.5, '°', key === 'light.cone' ? 1 : -Infinity, key === 'light.cone' ? 179 : Infinity);
  if (key === 'cam.blur' || key === 'light.intensity' || key === 'light.feather') return raw(0.5, '%', 0, key === 'light.feather' ? 100 : Infinity);
  if (key.startsWith('gfx.') && prop?.param) {
    const p = prop.param;
    const suffix = p.type === 'angle' ? '°' : p.type === 'percent' ? '%' : p.type === 'point' ? ' px' : '';
    return raw(p.step ?? (p.type === 'point' ? 1 : 0.1), suffix, p.min ?? -Infinity, p.max ?? Infinity);
  }
  if (key.startsWith('mask.')) {
    if (key.endsWith('.opacity')) return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.5, suffix: '%' };
    return raw(0.5, ' px', key.endsWith('.feather') ? 0 : -Infinity);
  }
  if (key.startsWith('ctrl.')) {
    const type = prop?.control?.type;
    if (type === 'angle') return raw(0.5, '°');
    if (type === 'checkbox') return raw(0.05, '', 0, 1);
    return raw(type === 'point' ? 1 : 0.1);
  }
  if (key === 'shape.repCopies') return { to: (v) => Math.round(v), from: (d) => Math.max(1, Math.min(100, d)), step: 0.05 };
  if (key === 'shape.repX' || key === 'shape.repY') return raw(1, ' px');
  if (key === 'shape.repRot') return raw(0.5, '°');
  if (key === 'shape.trimStart' || key === 'shape.trimEnd') return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.25, suffix: '%' };
  if (key === 'shape.trimOffset' || key === 'shape.repScale') return { to: (v) => v * 100, from: (d) => d / 100, step: 0.25, suffix: '%' };
  if (key === 'shape.repOpacity') return { to: (v) => v * 100, from: (d) => Math.max(0, Math.min(1, d / 100)), step: 0.5, suffix: '%' };
  if (key === 'x') return { to: (v) => rx + v * W, from: (d) => (d - rx) / W, step: 1 };
  if (key === 'y') return { to: (v) => ry + v * H, from: (d) => (d - ry) / H, step: 1 };
  if (key === 'ax') return { to: (v) => v * W, from: (d) => d / W, step: 1 };
  if (key === 'ay') return { to: (v) => v * H, from: (d) => d / H, step: 1 };
  if (key === 'rotation') return { to: (v) => v, from: (d) => d, step: 0.5, suffix: '°' };
  const clamp = key === 'opacity' ? [0, 1] : key === 'volume' ? [0, 2] : key.startsWith('fx.') ? [0, 1.5] : [-100, 100];
  return { to: (v) => v * 100, from: (d) => Math.max(clamp[0], Math.min(clamp[1], d / 100)), step: 0.5, suffix: '%' };
}

const VIEWS = [['active', 'Active Camera'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'], ['top', 'Top'], ['bottom', 'Bottom'], ['custom', 'Custom View']];

const KIND_ICONS = { camera: Camera, light: Lightbulb, model: Box, video: Film, image: ImageIcon, gif: ImageIcon, audio: Music, text: Type, shape: Shapes, sticker: Sparkles, compound: Layers2, adjustment: SquareStack, null: Crosshair, color: Frame };

/** Times of all keyframes of a property (its keys share one row). */
function keyTimes(clip, prop) {
  const out = [];
  for (const k of prop.keys) for (const f of clip.keyframes?.[k] || []) if (!out.some((t) => near(t, f.t))) out.push(f.t);
  return out.sort((a, b) => a - b);
}

function tickStep(pps, fps) {
  const steps = [1 / fps, 2 / fps, 5 / fps, 10 / fps, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((s) => s * pps >= 64) || 600;
}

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
  const outlineW = compact ? Math.round(Math.max(150, Math.min(300, (rootW || 400) * 0.42))) : prefOutlineW;
  const comp = useMemo(() => compAt(doc, rawPath), [doc, rawPath]);
  const path = comp.path;
  const fps = doc.settings.fps || 30;
  const { width: W, height: H } = frameSize(doc.settings);
  const layers = useMemo(() => layersOf(comp), [comp]);
  const mediaOf = mediaResolver();

  const [open, setOpen] = useState({}); // clip id -> 'all' | 'effects' | [prop ids]
  // folded effect rows: `${clipId}:group` (the whole Effects group) or an effect id
  const [fold, setFold] = useState({});
  const toggleFold = (key) => setFold((f) => ({ ...f, [key]: !f[key] }));
  const [hideShy, setHideShy] = useState(false);
  const [query, setQuery] = useState('');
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
  const laneRef = useRef(null);
  const bodyRef = useRef(null);
  const keySelRef = useRef(keySel);
  keySelRef.current = keySel;

  // the composition went away (undo, deleted): show the nearest one still there
  useEffect(() => {
    if (path.length !== rawPath.length) S().setCompPath(path);
  }, [path, rawPath]);

  useEffect(() => {
    const el = laneRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setLaneW(Math.max(100, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const span = comp.duration / view.zoom;
  const pps = laneW / span;
  const viewStart = Math.max(0, Math.min(view.start, comp.duration - span));
  const xOf = (t) => (t - viewStart) * pps;
  const tOf = (px) => viewStart + px / pps;
  const snapT = (t) => Math.round(t * fps) / fps;

  // ---- rows ---------------------------------------------------------------------------------
  const q = query.trim().toLowerCase();
  const rows = [];
  for (const layer of layers) {
    const { clip } = layer;
    if (hideShy && clip.shy) continue;
    const props = propsFor(clip, mediaOf(clip.mediaId));
    const o = open[clip.id];
    let shown = q ? props.filter((p) => p.label.toLowerCase().includes(q)) : o === 'all' ? props : o === 'effects' ? props.filter((p) => p.group === 'Effects') : Array.isArray(o) ? props.filter((p) => o.includes(p.id)) : [];
    // folded effects keep their title row; a folded group keeps only its own row (not while searching)
    if (!q) shown = shown.filter((p) => p.group !== 'Effects' || p.groupHeader || (!fold[`${clip.id}:group`] && (p.header || !p.effect || !fold[p.effect.id])));
    if (q && !shown.length && !clip.name?.toLowerCase().includes(q)) continue;
    rows.push({ type: 'layer', layer, twirled: !!o || (q && shown.length > 0) });
    for (const prop of shown) {
      rows.push({ type: 'prop', layer, prop });
      if (clip.expr?.[prop.id]) rows.push({ type: 'expr', layer, prop });
    }
  }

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
  const reveal = (ids, propIds, add) =>
    setOpen((cur) => {
      const next = { ...cur };
      for (const id of ids) {
        const base = add && Array.isArray(cur[id]) ? cur[id] : [];
        const list = [...new Set([...base, ...propIds])];
        next[id] = list.length ? list : undefined;
      }
      return next;
    });
  const revealAnimated = (ids) =>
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

  /** UU: every property changed from its default, keyframed, driven by an expression, or added (effects, masks). */
  const revealModified = (ids) =>
    setOpen((cur) => {
      const next = { ...cur };
      for (const id of ids) {
        const c = comp.clips.find((x) => x.id === id);
        if (!c) continue;
        const changed = propsFor(c, mediaOf(c.mediaId)).filter((p) => {
          if (p.static) return false;
          if (p.keys.some((k) => c.keyframes?.[k]?.length) || c.expr?.[p.id]) return true;
          if (p.group === 'Effects' || p.group === 'Masks') return true;
          return p.keys.some((k) => k in DEFAULTS && Math.abs((valueAt(c, k, 0) ?? DEFAULTS[k]) - DEFAULTS[k]) > 1e-6);
        }).map((p) => p.id);
        next[id] = changed.length ? changed : undefined;
      }
      return next;
    });

  const addLayer = (kind, lightType) => {
    const id = commitComp(path, (cd, c, d) => newLayer(cd, c, kind, d.workArea, { W, H, lightType }));
    if (id) {
      S().select([id]);
      if (kind === 'camera' || kind === 'light') setOpen((o) => ({ ...o, [id]: 'all' }));
    }
  };
  const doPrecompose = async () => {
    const ids = selLayers();
    if (!ids.length) return S().notify('Select the layers to precompose');
    const n = comp.clips.filter((c) => c.kind === 'compound').length + 1;
    const name = await askText({ title: 'Precompose', label: 'New composition name', value: `Pre-comp ${n}`, confirmLabel: 'Precompose' });
    if (name == null) return;
    const id = commitComp(path, (cd) => {
      const made = precompose(cd, ids, toCompTime(comp, S().time), W, H);
      const c = cd.clips.find((x) => x.id === made);
      if (c) c.name = name || c.name;
      return made;
    });
    if (id) S().select([id]);
  };
  const openComp = (id) => S().setCompPath([...path, id]);
  const deleteLayers = (ids) => {
    if (!ids.length) return;
    commitComp(path, (cd) => {
      ops.deleteClips(cd, ids, false);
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
  const restackTo = (id, beforeId) => {
    const layer = layers.find((l) => l.clip.id === id);
    if (layer && isPinned(comp, layer)) return S().notify('Footage on the magnetic main track stays at the bottom. Turn Magnetic off to restack it.');
    commitComp(path, (cd, c) => {
      const order = layerOrder(cd).filter((x) => x !== id);
      const at = beforeId ? order.indexOf(beforeId) : -1;
      order.splice(at < 0 ? order.length : at, 0, id);
      restack(cd, order, c.magnetic);
    });
  };
  const moveInStack = (dir) => {
    // Ctrl+] / Ctrl+[: one up / down; with Shift: to the top / bottom
    const ids = selLayers();
    if (ids.length !== 1) return;
    const order = layers.filter((l) => l.clip.kind !== 'audio').map((l) => l.clip.id);
    const i = order.indexOf(ids[0]);
    if (i < 0) return;
    const target = dir === 'top' ? order[0] : dir === 'up' ? order[i - 1] : dir === 'down' ? order[i + 2] : null;
    if (dir === 'up' && i === 0) return;
    restackTo(ids[0], target ?? null);
  };

  // ---- keyboard (After Effects shortcuts; Space, arrows, undo... stay with Basic mode's handler) ---
  useEffect(() => {
    const onKey = (e) => {
      const tg = e.target;
      if (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      const t = compTime();
      const ids = selLayers();
      let fn = null;
      // leave a nested composition: Alt+Up, or Esc with nothing selected
      if (!comp.root && ((e.altKey && e.code === 'ArrowUp') || (e.code === 'Escape' && !mod && !ids.length && !keySelRef.current.length))) fn = () => S().setCompPath(path.slice(0, -1));
      else if (mod && e.altKey && e.code === 'KeyA') fn = toggleAnchorTool;
      else if (mod && e.shiftKey && e.code === 'KeyC') fn = doPrecompose;
      else if (mod && e.shiftKey && e.code === 'KeyD') fn = () => ids.length && commitComp(path, (cd) => splitLayers(cd, t, ids));
      else if (mod && !e.shiftKey && e.code === 'KeyD') fn = () => ids.length && S().select(commitComp(path, (cd) => ops.duplicateClips(cd, ids)));
      else if (mod && e.code === 'KeyA') fn = () => S().select(layers.map((l) => l.clip.id));
      else if (mod && e.code === 'BracketRight') fn = () => moveInStack(e.shiftKey ? 'top' : 'up');
      else if (mod && e.code === 'BracketLeft') fn = () => moveInStack(e.shiftKey ? 'bottom' : 'down');
      else if (mod && e.shiftKey && e.code === 'KeyN') fn = () => {
        const c = comp.clips.find((x) => x.id === ids[0]);
        if (c && c.kind !== 'audio') newMask(c, 'rect');
      };
      else if (!mod && !e.altKey && e.code === 'KeyM' && ids.some((id) => comp.clips.find((c) => c.id === id)?.masks?.length)) fn = () => {
        // M: the mask paths of the selected layers (Shift+M: every mask property)
        for (const id of ids) {
          const c = comp.clips.find((x) => x.id === id);
          const props = (c?.masks || []).flatMap((m) => (e.shiftKey ? ['path', 'feather', 'opacity', 'expansion'] : ['path']).map((f) => `mask.${m.id}.${f}`));
          if (props.length) reveal([id], props, false);
        }
      };
      else if (!mod && !e.altKey && e.code === 'KeyF' && ids.some((id) => comp.clips.find((c) => c.id === id)?.masks?.length)) fn = () => {
        // F: mask feather
        for (const id of ids) {
          const c = comp.clips.find((x) => x.id === id);
          const props = (c?.masks || []).map((m) => `mask.${m.id}.feather`);
          if (props.length) reveal([id], props, e.shiftKey);
        }
      };
      else if (mod && e.altKey && e.code === 'KeyT') fn = () => {
        const c = comp.clips.find((x) => x.id === ids[0]);
        if (c && ['video', 'audio', 'gif', 'compound'].includes(c.kind)) toggleRemap(c);
      };
      else if (e.code === 'F3' && e.shiftKey) fn = () => setGraph((g) => !g);
      else if (e.code === 'Numpad0') fn = ramPreview;
      else if (mod && !e.shiftKey && e.code === 'KeyM') fn = () => {
        // Ctrl+M: add this composition to the Render Queue
        useRenderQueue.getState().add(queueItemFor(S().doc, S().compPath));
        (S().dockActive ? S().showPanel('renderQueue') : setRqOpen(true));
      };
      else if (!mod && !e.altKey && e.code === 'KeyC' && comp.clips.some((c) => c.threeD || ['camera', 'light', 'model'].includes(c.kind))) fn = () => {
        // C: cycle the camera tools, as in After Effects
        const order = ['orbit', 'track', 'dolly'];
        const cur = S().canvasTool?.type === 'camera3d' ? order.indexOf(S().canvasTool.mode) : -1;
        S().setCanvasTool({ type: 'camera3d', mode: order[(cur + 1) % order.length] });
      };
      else if (e.code === 'F9') fn = () => assistKeys(keySelRef.current, e.shiftKey && mod ? 'easeOut' : e.shiftKey ? 'easeIn' : 'easy');
      else if (mod || e.altKey) {
        if (e.altKey && !mod && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
          // Alt+[ / Alt+]: trim the in / out point to the playhead
          const edge = e.code === 'BracketLeft' ? 'start' : 'end';
          fn = () => ids.length && commitComp(path, (cd, c) => ids.forEach((id) => trimLayer(cd, c, id, edge, t)));
        }
      } else {
        const prop = TRANSFORM.find((p) => p.short === e.code);
        if (prop) fn = () => reveal(selectedOrAll(), [prop.id], e.shiftKey);
        else if (e.code === 'KeyU') {
          const double = Date.now() - lastU < 450;
          lastU = double ? 0 : Date.now();
          fn = () => (double ? revealModified(selectedOrAll()) : revealAnimated(selectedOrAll()));
        } else if (e.code === 'KeyL') fn = () => {
          // L: audio levels of the layers that have sound
          for (const id of selectedOrAll()) {
            const c = comp.clips.find((x) => x.id === id);
            if (c && propsFor(c, mediaOf(c.mediaId)).some((p) => p.id === 'volume')) reveal([id], ['volume'], e.shiftKey);
          }
        };
        else if (e.code === 'KeyE') fn = () => {
          // E: the effects of the selected layers
          for (const id of selectedOrAll()) {
            const c = comp.clips.find((x) => x.id === id);
            const ids2 = c ? propsFor(c, mediaOf(c.mediaId)).filter((p) => p.group === 'Effects').map((p) => p.id) : [];
            if (ids2.length) reveal([id], ids2, e.shiftKey);
          }
        };
        else if (e.code === 'KeyB' && comp.root) fn = () => S().commit((d) => setWorkArea(d, t, d.workArea?.end ?? comp.duration));
        else if (e.code === 'KeyN' && comp.root) fn = () => S().commit((d) => setWorkArea(d, d.workArea?.start ?? 0, t));
        else if (e.code === 'KeyJ' || e.code === 'KeyK') fn = () => jumpKey(e.code === 'KeyK' ? 1 : -1);
        else if (e.code === 'KeyI' || e.code === 'KeyO') {
          fn = () => {
            const c = comp.clips.find((x) => x.id === ids[0]);
            if (c) seekComp(e.code === 'KeyI' ? c.start : clipEnd(c) - 1 / fps);
          };
        } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
          // [ / ]: move the layer so its in / out point sits at the playhead
          fn = () => ids.length && commitComp(path, (cd, c) => {
            const orig = Object.fromEntries(ids.map((id) => [id, cd.clips.find((x) => x.id === id).start]));
            const first = cd.clips.find((x) => x.id === ids[0]);
            const dt = e.code === 'BracketLeft' ? t - first.start : t - clipEnd(first);
            moveLayers(cd, c, orig, dt);
          });
        } else if ((e.code === 'Delete' || e.code === 'Backspace') && (keySelRef.current.length || ids.length)) {
          fn = () => (keySelRef.current.length ? deleteKeys(keySelRef.current) : deleteLayers(ids));
        }
      }
      if (fn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        fn();
      }
    };
    window.addEventListener('keydown', onKey, true);
    // the Preview panel's RAM preview button
    window.addEventListener('studio:ram-preview', ramPreview);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('studio:ram-preview', ramPreview);
    };
  });

  /** J / K: previous / next keyframe or layer edge of the selected (or all) layers. */
  const jumpKey = (dir) => {
    const t = compTime();
    const pts = [];
    for (const id of selectedOrAll()) {
      const c = comp.clips.find((x) => x.id === id);
      if (!c) continue;
      pts.push(c.start, clipEnd(c));
      for (const frames of Object.values(c.keyframes || {})) for (const f of frames) pts.push(c.start + f.t);
    }
    const next = dir > 0 ? pts.filter((p) => p > t + 1e-4).sort((a, b) => a - b)[0] : pts.filter((p) => p < t - 1e-4).sort((a, b) => b - a)[0];
    if (next != null) seekComp(next);
  };

  // ---- pointer helpers ----------------------------------------------------------------------
  const drag = (e, onMove, onUp) => {
    const move = (ev) => onMove(ev);
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      onUp?.(ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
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

  const onRulerDown = (e) => {
    if (e.button !== 0) return;
    seekComp(snapT(tOf(laneX(e))));
    drag(e, (ev) => seekComp(snapT(tOf(laneX(ev)))));
  };

  const onWorkAreaDown = (e, part) => {
    e.stopPropagation();
    const w0 = doc.workArea || { start: 0, end: comp.duration };
    const t0 = tOf(laneX(e));
    let first = true;
    drag(e, (ev) => {
      if (first) S().checkpoint();
      first = false;
      const dt = tOf(laneX(ev)) - t0;
      const len = w0.end - w0.start;
      S().mutate((d) => {
        if (part === 'start') setWorkArea(d, snapT(Math.max(0, w0.start + dt)), w0.end);
        else if (part === 'end') setWorkArea(d, w0.start, snapT(Math.min(comp.duration, w0.end + dt)));
        else {
          const s = snapT(Math.max(0, Math.min(comp.duration - len, w0.start + dt)));
          setWorkArea(d, s, s + len);
        }
      });
    });
  };

  const onBarDown = (e, layer, part) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const { clip } = layer;
    if (clip.locked) return;
    if (!S().selection.includes(clip.id)) S().select([clip.id], e.shiftKey || e.ctrlKey);
    const x0 = e.clientX;
    let moved = false;
    const ids = part === 'body' ? selLayers().filter((id) => !comp.clips.find((c) => c.id === id)?.locked) : [clip.id];
    const pinned = part === 'body' && ids.some((id) => isPinned(comp, layers.find((l) => l.clip.id === id)));
    const orig = Object.fromEntries(ids.map((id) => [id, comp.clips.find((c) => c.id === id).start]));
    const ctiT = compTime();
    drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) {
        if (pinned) {
          S().notify('Footage on the magnetic main track is moved in Basic mode, or turn Magnetic off here.');
          moved = true;
          return;
        }
        S().checkpoint();
      }
      moved = true;
      if (pinned) return;
      if (part === 'body') {
        let dt = (ev.clientX - x0) / pps;
        const lead = orig[clip.id] + dt;
        // snap the dragged layer's in point to the playhead, otherwise to frames
        dt = (Math.abs(lead - ctiT) * pps < 6 ? ctiT : snapT(lead)) - orig[clip.id];
        mutateComp(path, (cd, c) => moveLayers(cd, c, orig, dt));
      } else {
        let t = tOf(laneX(ev));
        t = Math.abs(t - ctiT) * pps < 6 ? ctiT : snapT(t);
        mutateComp(path, (cd, c) => trimLayer(cd, c, clip.id, part, t));
      }
    });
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
    drag(e, (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) S().checkpoint();
      moved = true;
      const target = clip.start + t + (ev.clientX - x0) / pps;
      dt = snapT(target) - clip.start - t;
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

  const keyMenu = (e, clip, prop, t) => {
    const me = { id: clip.id, prop: prop.id, t };
    const sel = keySelRef.current.some((k) => k.id === me.id && k.prop === me.prop && near(k.t, t)) ? keySelRef.current : [me];
    setKeySel(sel);
    openMenu(e, [
      { label: 'Linear', onClick: () => assistKeys(sel, 'linear') },
      { label: 'Easy Ease', shortcut: 'F9', onClick: () => assistKeys(sel, 'easy') },
      { label: 'Easy Ease In', shortcut: 'Shift+F9', onClick: () => assistKeys(sel, 'easeIn') },
      { label: 'Easy Ease Out', shortcut: 'Ctrl+Shift+F9', onClick: () => assistKeys(sel, 'easeOut') },
      { label: 'Toggle Hold Keyframe', onClick: () => assistKeys(sel, 'hold') },
      { label: 'Keyframe Velocity…', disabled: sel.length > 1 || !!prop.paint, onClick: () => setKvOpen({ clipId: clip.id, propId: prop.id, t }) },
      '-',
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
    const { clip } = layer;
    if (e.shiftKey || e.ctrlKey || e.metaKey) S().select([clip.id], true);
    else if (!S().selection.includes(clip.id)) S().select([clip.id]);
    setKeySel([]);
    if (clip.kind === 'audio') return;
    const y0 = e.clientY;
    let active = false;
    let before = undefined;
    drag(e, (ev) => {
      if (!active && Math.abs(ev.clientY - y0) < 5) return;
      active = true;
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
      setDrop({ y: y - box.top + bodyRef.current.scrollTop });
    }, () => {
      setDrop(null);
      if (!active || before === clip.id) return;
      const beforeLayer = layers.find((l) => l.clip.id === before);
      restackTo(clip.id, beforeLayer && beforeLayer.clip.kind !== 'audio' ? before : null);
    });
  };

  const layerMenu = (e, layer) => {
    const { clip } = layer;
    if (!S().selection.includes(clip.id)) S().select([clip.id]);
    const ids = S().selection.includes(clip.id) ? selLayers() : [clip.id];
    const t = compTime();
    openMenu(e, [
      clip.kind === 'compound' && { label: 'Open composition', onClick: () => openComp(clip.id) },
      clip.kind === 'compound' && { label: 'Save as Motion Graphics template…', onClick: () => saveTemplate(clip) },
      !['audio', 'camera', 'light'].includes(clip.kind) && { label: 'Anchor Point…', shortcut: 'Ctrl+Alt+A', onClick: () => (S().select([clip.id]), S().anchorTool || toggleAnchorTool()) },
      owner && clip.kind !== 'audio' && { label: 'Add to Essential Graphics', items: exposable(clip).map((x) => ({ label: x.label, onClick: () => expose(clip, x.type, null, `${clip.name || clip.kind} ${x.label}`) })) },
      { label: 'Rename…', onClick: () => rename(clip) },
      ['video', 'audio', 'gif', 'compound'].includes(clip.kind) && {
        label: clip.keyframes?.remap?.length ? 'Disable time remapping' : 'Enable time remapping',
        shortcut: 'Ctrl+Alt+T',
        onClick: () => toggleRemap(clip),
      },
      clip.kind === 'shape' && { label: 'Add', items: [
        { label: `${clip.shape?.trim ? '✓  ' : '    '}Trim Paths`, onClick: () => (commitComp(path, (cd) => setShapeOp(cd, clip.id, 'trim', !clip.shape?.trim)), reveal([clip.id], ['shape.trimStart', 'shape.trimEnd', 'shape.trimOffset'], true)) },
        { label: `${clip.shape?.repeat ? '✓  ' : '    '}Repeater`, onClick: () => (commitComp(path, (cd) => setShapeOp(cd, clip.id, 'repeat', !clip.shape?.repeat)), reveal([clip.id], REPEATER.map((p) => p.id), true)) },
      ] },
      clip.kind !== 'audio' && { label: 'Effect', items: effectMenu(ids) },
      { label: 'Keyframe Assistant', items: [
        { label: `Sequence Layers${ids.length > 1 ? '' : ' (select 2 or more)'}…`, disabled: ids.length < 2, onClick: async () => {
          const o = Number(await askText({ title: 'Sequence Layers', label: 'Overlap (seconds, 0 for back to back)', value: '0' }));
          if (o >= 0) commitComp(path, (cd) => sequenceLayers(cd, ids, o));
        } },
        { label: 'Convert Audio to Keyframes', onClick: audioKeys },
      ] },
      clip.kind !== 'audio' && { label: 'Puppet Pin tool', onClick: () => puppetTool(clip) },
      clip.kind !== 'audio' && { label: 'Paint on this layer', onClick: () => paintTool(clip) },
      clip.paint?.strokes?.length > 0 && { label: `Clear paint (${clip.paint.strokes.length} strokes)`, onClick: () => commitComp(path, (cd) => clearPaint(cd, clip.id)) },
      clip.kind === 'video' && { label: 'Track & AI', items: trackMenu(ids) },
      clip.kind !== 'audio' && { label: 'New mask', shortcut: 'Ctrl+Shift+N', items: [
        { label: 'Rectangle', onClick: () => newMask(clip, 'rect') },
        { label: 'Ellipse', onClick: () => newMask(clip, 'ellipse') },
        { label: 'Pen (draw in the viewer)…', disabled: !comp.root, onClick: () => newMask(clip, 'pen') },
      ] },
      clip.kind !== 'audio' && { label: 'Expression controls', items: CONTROL_TYPES.map(([type, label]) => ({ label, onClick: () => (commitComp(path, (cd) => addControl(cd, clip.id, type)), setOpen((o) => ({ ...o, [clip.id]: 'all' }))) })) },
      clip.kind !== 'audio' && { label: `${clip.motionBlur ? '✓  ' : '    '}Motion blur`, onClick: () => toggleSwitch(clip, 'motionBlur') },
      { label: 'Precompose…', shortcut: 'Ctrl+Shift+C', onClick: doPrecompose },
      { label: 'Split layer', shortcut: 'Ctrl+Shift+D', onClick: () => commitComp(path, (cd) => splitLayers(cd, t, ids)) },
      { label: 'Duplicate', shortcut: 'Ctrl+D', onClick: () => S().select(commitComp(path, (cd) => ops.duplicateClips(cd, ids))) },
      '-',
      { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', onClick: () => restackTo(clip.id, layers.find((l) => l.clip.kind !== 'audio')?.clip.id) },
      { label: 'Send to back', shortcut: 'Ctrl+Shift+[', onClick: () => restackTo(clip.id, null) },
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
    reveal([clip.id], [`mask.${maskId}.path`], true);
    S().select([clip.id]);
    S().setActiveMask({ clipId: clip.id, maskId });
  };

  /** Effect ▸ group ▸ effect, for the given layers (only the effects that fit them). */
  const applyEffect = (ids, type) => {
    if (!ids.length) return S().notify('Select the layers to add the effect to');
    const added = commitComp(path, (cd) => addEffect(cd, ids, type));
    if (!added?.length) return S().notify(GFX_BY_TYPE[type]?.audio ? 'Audio effects go on audio or video layers' : 'That effect needs a layer with a picture');
    // show just the effects, the new one open and the others folded to their names
    const added2 = new Set(added);
    setFold((f) => {
      const next = { ...f };
      for (const id of ids) {
        next[`${id}:group`] = false;
        for (const e of comp.clips.find((c) => c.id === id)?.gfx || []) next[e.id] = true;
      }
      for (const id of added2) next[id] = false;
      return next;
    });
    setOpen((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, o[id] === 'all' ? 'all' : 'effects'])) }));
  };
  const effectMenu = (ids) => {
    const clips = ids.map((id) => comp.clips.find((c) => c.id === id)).filter(Boolean);
    const fits = (d) => !clips.length || clips.some((c) => effectFits(c, d.type));
    return GFX_GROUPS.map((g) => {
      const list = GFX.filter((d) => d.group === g && fits(d));
      return list.length && { label: g, items: list.map((d) => ({ label: d.name, onClick: () => applyEffect(ids, d.type) })) };
    }).filter(Boolean);
  };
  // the searchable Effects & Presets browser
  const effectBrowser = (e, ids) => openMenu(e, [{ render: (close) => <EffectBrowser ids={ids} path={path} comp={comp} onApply={(type) => (close(), applyEffect(ids, type))} onClose={close} onPresetApplied={() => setOpen((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, 'all'])) }))} /> }]);

  /** RAM preview (Numpad 0): render the work area ahead, then play it in real time. */
  const ramPreview = async () => {
    if (!comp.root) return S().notify('RAM preview works on the project composition. Go back to it to cache frames.');
    const d = S().doc;
    const w = d.workArea?.end > d.workArea?.start ? d.workArea : { start: 0, end: comp.duration };
    const size = cacheSize(getPlayer(), cacheSettings().resolution);
    if (!size) return;
    S().setPlaying(false);
    const task = 'ram-preview';
    S().addTask({ id: task, label: 'RAM preview', progress: 0, cancel: () => cancelRamPreview() });
    try {
      const { cached: n, full } = await buildRamPreview(d, {
        from: w.start, to: w.end, width: size.width, height: size.height, fps, focus: w.start,
        onProgress: (p) => S().updateTask(task, { progress: p }),
        isCurrent: () => sameContent(S().doc, d),
      });
      if (!sameContent(S().doc, d)) return;
      if (full) S().notify('The preview cache is full: part of the work area was cached. Raise the memory limit or lower the cache resolution (GPU panel → Preview cache).');
      if (n) {
        S().setTime(w.start);
        S().setPlaying(true);
      }
    } catch (err) {
      S().notify(`RAM preview failed: ${err.message}`, 'error');
    } finally {
      S().removeTask(task);
    }
  };

  /** Tracker & AI tools for the selected footage layer (a second selected layer gets the corner pin). */
  const trackMenu = (ids) => {
    const clips = ids.map((id) => comp.clips.find((c) => c.id === id)).filter(Boolean);
    const footage = clips.find((c) => c.kind === 'video');
    const other = clips.find((c) => c !== footage && c.kind !== 'audio');
    const off = !footage;
    return [
      off && { label: 'Select a video layer first', disabled: true },
      { label: 'Track Motion (one point → null)', disabled: off, onClick: () => trackMotion(footage.id) },
      { label: 'Two-Point Track (move, turn, scale → null)', disabled: off, onClick: () => trackMotion(footage.id, true) },
      { label: other ? `Corner Pin onto “${other.name || other.kind}”` : 'Corner Pin (planar, onto a new solid)', disabled: off, onClick: () => trackCornerPin(footage.id, other?.id) },
      '-',
      { label: '3D Camera Tracker (solve the camera → Camera layer)', disabled: off, onClick: () => cameraTrack(footage.id) },
      { label: 'Warp Stabilizer', disabled: off, items: [['Low smoothness', 25], ['Medium', 50], ['High', 90]].map(([l, v]) => ({ label: l, onClick: () => warpStabilize(footage.id, v) })) },
      '-',
      { label: 'Face Tracking (outline mask)', disabled: off, onClick: () => faceTrack(footage.id, 'outline') },
      { label: 'Face Tracking (eye, nose, mouth nulls)', disabled: off, onClick: () => faceTrack(footage.id, 'features') },
      { label: 'Roto Brush (separate the subject)', disabled: off, onClick: () => rotoBrushLayer(footage.id) },
      '-',
      { label: 'Content-Aware Fill (remove what a mask covers)', disabled: off || !footage?.masks?.length, items: (footage?.masks || []).map((m) => ({
        label: m.name,
        items: [
          { label: 'Object (fill from other frames)', onClick: () => contentAwareFill(footage.id, m.id, { method: 'object' }) },
          { label: 'Edge Blend (spread the edges, for still shots)', onClick: () => contentAwareFill(footage.id, m.id, { method: 'edge' }) },
        ],
      })) },
      footage && !footage.masks?.length && { label: '…draw a mask around the object first (it can be tracked)', disabled: true },
      footage?.masks?.length && '-',
      ...(footage?.masks || []).map((m) => ({ label: `Track ${m.name}`, onClick: () => trackMask(footage.id, m.id) })),
    ];
  };

  // ---- Essential Graphics: this comp's exposed properties live on the compound clip that holds it
  const owner = comp.root ? null : comp.chain[comp.chain.length - 1].clip;
  const ownerPath = path.slice(0, -1);
  const expose = (layer, type, key, label) => {
    commitComp(ownerPath, (cd) => {
      const o = cd.clips.find((x) => x.id === owner.id);
      if (o?.nested) addEssential(o.nested, layer, type, key, label);
    });
    S().notify(`Added “${label}” to Essential Graphics. Select this comp's layer in its parent to set it.`);
  };
  const editEssentials = (fn) =>
    commitComp(ownerPath, (cd) => {
      const o = cd.clips.find((x) => x.id === owner.id);
      if (o?.nested?.essentials) fn(o.nested.essentials, o);
    });
  const essentialsMenu = () => {
    const list = essentialsOf(owner);
    return [
      !list.length && { label: 'Nothing exposed yet: right-click a property or a layer → Add to Essential Graphics', disabled: true },
      ...list.map((e, i) => ({
        label: e.label,
        items: [
          { label: 'Rename…', onClick: async () => {
            const name = await askText({ title: 'Rename control', label: 'Name shown in the template', value: e.label });
            if (name) editEssentials((l) => (l.find((x) => x.id === e.id).label = name));
          } },
          { label: 'Move up', disabled: i === 0, onClick: () => editEssentials((l) => l.splice(i - 1, 0, ...l.splice(i, 1))) },
          { label: 'Move down', disabled: i === list.length - 1, onClick: () => editEssentials((l) => l.splice(i + 1, 0, ...l.splice(i, 1))) },
          '-',
          { label: 'Remove', danger: true, onClick: () => editEssentials((l, o) => {
            l.splice(i, 1);
            if (o.essentialValues) delete o.essentialValues[e.id];
          }) },
        ],
      })),
      '-',
      { label: 'Save this composition as a Motion Graphics template…', onClick: () => saveTemplate(owner) },
    ];
  };
  const saveTemplate = async (clip) => {
    const name = await askText({ title: 'Save Motion Graphics template', label: 'Template name', value: clip.name || 'Template' });
    if (!name) return;
    const tpl = templateFrom(clip, name);
    S().setPref('mogrts', [...(S().prefs.mogrts || []).filter((t) => t.name !== name), tpl]);
    S().notify(tpl.media.length ? `Saved “${name}”. It uses media files from this project, which other projects won't have.` : `Saved “${name}”. Add it from + Layer → From template, or the Templates panel in Basic mode.`);
  };
  const insertTemplate = (tpl) => {
    const id = commitComp(path, (cd) => {
      const clip = clipFromTemplate(tpl);
      clip.start = Math.max(0, compTime());
      return placeOnTop(cd, clip);
    });
    if (id) S().select([id]);
  };

  // ---- data files (CSV / JSON) that expressions read with data("name") ----
  const sources = doc.dataSources || [];
  const importData = async (replace) => {
    const [file] = await pickFiles({ accept: '.csv,.json,.tsv,.txt', multiple: false });
    if (!file) return;
    try {
      const src = await readDataFile(file);
      S().commit((d) => {
        d.dataSources ||= [];
        if (replace) {
          // same name as before, so the expressions that read it keep working
          const i = d.dataSources.findIndex((x) => x.id === replace.id);
          if (i >= 0) d.dataSources[i] = { ...src, id: replace.id, name: replace.name };
        } else {
          let name = src.name, n = 2;
          while (d.dataSources.some((x) => x.name === name)) name = src.name.replace(/(\.[^.]+)?$/, ` ${n++}$1`);
          d.dataSources.push({ ...src, name });
        }
      });
      S().notify(replace ? `Updated ${replace.name}: everything linked to it follows` : `Imported ${file.name}. Use data("${file.name}") in an expression.`);
    } catch (err) {
      S().notify(`${file.name}: ${err.message}`, 'error');
    }
  };
  const chart = async (src) => {
    const cols = columnsOf(src.rows);
    const nums = cols.filter((c) => c.numeric);
    if (!nums.length) return S().notify(`${src.name} has no column of numbers to chart`, 'error');
    const value = nums.length === 1 ? nums[0].key : await askChoice({ title: 'Bar chart', message: 'Which column sets the bar heights?', options: nums.map((c) => ({ value: c.key, label: c.key })) });
    if (!value) return;
    const others = cols.filter((c) => c.key !== value);
    const label = others.length <= 1 ? others[0]?.key ?? value : await askChoice({ title: 'Bar chart', message: 'Which column names the bars?', options: others.map((c) => ({ value: c.key, label: c.key })) });
    if (!label) return;
    if (src.rows.length > 40 && !(await askConfirm({ title: 'Bar chart', message: `${src.rows.length} rows make ${src.rows.length * 3} layers. Continue?`, confirmLabel: 'Make chart' }))) return;
    const ids = commitComp(path, (cd, c, d) => buildBarChart(cd, c, src, label, value, W, H, comp.root ? d.workArea : null));
    if (ids?.length) S().select(ids);
    S().notify(`Bar chart from ${src.name}: edit the file (Data → Replace) and the chart follows`);
  };
  const dataMenu = () => [
    { label: 'Import CSV or JSON…', onClick: () => importData(null) },
    sources.length > 0 && '-',
    ...sources.map((src) => ({
      label: `${src.name} (${Array.isArray(src.rows) ? `${src.rows.length} rows` : 'object'})`,
      items: [
        Array.isArray(src.rows) && { label: 'Make a bar chart…', onClick: () => chart(src) },
        { label: 'Copy expression', onClick: () => {
          const col = columnsOf(src.rows)[0]?.key;
          const code = Array.isArray(src.rows) && col ? `data(${JSON.stringify(src.name)})[0][${JSON.stringify(col)}]` : `data(${JSON.stringify(src.name)})`;
          navigator.clipboard?.writeText(code);
          S().notify(`Copied: ${code}`);
        } },
        { label: 'Replace with a new version…', onClick: () => importData(src) },
        '-',
        { label: 'Remove', danger: true, onClick: () => S().commit((d) => (d.dataSources = (d.dataSources || []).filter((x) => x.id !== src.id))) },
      ],
    })),
  ];

  /** Convert Audio to Keyframes: the comp's loudness per frame on a null's slider. */
  const audioKeys = async () => {
    const d = S().doc;
    const view = comp.root ? d : { ...d, tracks: comp.tracks, clips: comp.clips };
    try {
      const mix = await renderMix(view, 0, comp.duration);
      if (!mix) return S().notify('This composition has no sound', 'error');
      const id = commitComp(path, (cd) => audioToKeyframes(cd, levelsOf(mix, fps), comp.duration));
      if (id) {
        S().select([id]);
        setOpen((o) => ({ ...o, [id]: 'all' }));
      }
      S().notify('Added “Audio Amplitude”: link properties to its slider, e.g. 100 + effect("Both Channels")()');
    } catch (err) {
      S().notify(`Couldn't read the audio: ${err.message}`, 'error');
    }
  };

  // ---- Puppet pins and paint: tools in the viewer, on the project composition ----
  const puppetTool = (clip) => {
    if (!comp.root) return S().notify('Puppet pins are placed in the project composition. Go back to it to pin this layer.');
    const effectId = commitComp(path, (cd) => ensurePuppet(cd, clip.id));
    S().select([clip.id]);
    seekComp(Math.max(compTime(), clip.start));
    S().setCanvasTool({ type: 'puppet', clipId: clip.id, effectId });
    S().notify('Click on the layer to add pins (at least 2), drag a pin to bend it (keyframed at the playhead). Alt+click removes a pin. Esc when done.');
  };
  const paintTool = (clip) => {
    if (!comp.root) return S().notify('Paint in the project composition. Go back to it to paint this layer.');
    S().select([clip.id]);
    seekComp(Math.max(compTime(), clip.start));
    S().setCanvasTool({ type: 'paint', clipId: clip.id, brush: { tool: 'brush', color: '#ff3b30', size: 24, opacity: 1, writeOn: 0, single: false } });
  };
  const brush = canvasTool?.type === 'paint' ? canvasTool.brush || {} : null;
  const setBrush = (changes) => S().setCanvasTool({ ...S().canvasTool, brush: { ...S().canvasTool.brush, ...changes } });

  const toggleRemap = (clip) => {
    const on = !clip.keyframes?.remap?.length;
    commitComp(path, (cd) => setTimeRemap(cd, clip.id, on));
    if (on) reveal([clip.id], ['remap'], true);
  };

  const rename = async (clip) => {
    const name = await askText({ title: 'Rename layer', label: 'Layer name', value: clip.name || '' });
    if (name != null) commitComp(path, (cd) => (cd.clips.find((x) => x.id === clip.id).name = name));
  };

  const toggleSwitch = (clip, key) => {
    const ids = S().selection.includes(clip.id) ? selLayers() : [clip.id];
    const value = !clip[key];
    commitComp(path, (cd) => ids.forEach((id) => {
      const c = cd.clips.find((x) => x.id === id);
      if (c) c[key] = value;
    }));
  };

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
  setExprScope({ clips: comp.clips, tracks: comp.tracks, W, H, fps, data: doc.dataSources || [] });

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
    ];
  };

  const propMenu = (e, clip, prop) => {
    const has = !!clip.expr?.[prop.id];
    openMenu(e, [
      { label: 'Show in Graph Editor', onClick: () => (setGraph(true), setGraphSel({ id: clip.id, prop: prop.id })) },
      '-',
      prop.keys.length > 0 && !prop.path && { label: 'Keyframe Assistant', items: assistantItems(clip, prop) },
      owner && prop.keys.length === 1 && !prop.path && { label: 'Add to Essential Graphics', onClick: () => expose(clip, 'number', prop.keys[0], `${clip.name || clip.kind} ${prop.label}`) },
      { label: has ? 'Remove expression' : 'Add expression', shortcut: 'Alt+click ⏱', disabled: !has && (prop.path || prop.param?.type === 'point'), onClick: () => commitComp(path, (cd) => setExpression(cd, clip.id, prop.id, has ? null : {})) },
      has && { label: clip.expr[prop.id].on === false ? 'Turn expression on' : 'Turn expression off', onClick: () => commitComp(path, (cd) => setExpression(cd, clip.id, prop.id, { on: clip.expr[prop.id].on === false })) },
      prop.control && '-',
      prop.control && { label: 'Rename control…', onClick: async () => {
        const name = await askText({ title: 'Rename control', label: 'Name', value: prop.control.name });
        if (name) commitComp(path, (cd) => (cd.clips.find((x) => x.id === clip.id).controls.find((x) => x.id === prop.control.id).name = name));
      } },
      prop.control && { label: 'Delete control', danger: true, onClick: () => commitComp(path, (cd) => removeControl(cd, clip.id, prop.control.id)) },
      prop.mask && '-',
      prop.mask && { label: 'Edit this mask in the viewer', onClick: () => S().setActiveMask({ clipId: clip.id, maskId: prop.mask.id }) },
      prop.mask && clip.kind === 'video' && { label: 'Track this mask (from the playhead)', onClick: () => trackMask(clip.id, prop.mask.id) },
      prop.mask && { label: 'Rename mask…', onClick: async () => {
        const name = await askText({ title: 'Rename mask', label: 'Name', value: prop.mask.name });
        if (name) commitComp(path, (cd) => setMaskField(cd, clip.id, prop.mask.id, { name }));
      } },
      prop.mask && { label: 'Delete mask', danger: true, onClick: () => commitComp(path, (cd) => removeMask(cd, clip.id, prop.mask.id)) },
      SHAPE_GROUPS.has(prop.group) && '-',
      SHAPE_GROUPS.has(prop.group) && { label: `Remove ${prop.group}`, danger: true, onClick: () => commitComp(path, (cd) => setShapeOp(cd, clip.id, prop.group === 'Trim Paths' ? 'trim' : 'repeat', false)) },
    ]);
  };

  const ctx = {
    comp, path, W, H, fps, xOf, pps, outlineW, layers, selection, keySel, open, setOpen,
    onBarDown, onKeyDownDiamond, keyMenu, startWhip, startReorder, layerMenu, toggleSwitch, openComp, rename,
    setKeySel, seekComp, linkParent, propMenu, graphSel, setGraphSel,
    revealProp: (id, propId) => reveal([id], [propId], true),
    fold, toggleFold, effectBrowser,
  };
  // nothing picked yet: the first animated property of the selected layer
  let pick = graphSel && comp.clips.find((c) => c.id === graphSel.id) ? graphSel : null;
  if (!pick && graph) {
    const c = comp.clips.find((x) => x.id === compSel[compSel.length - 1]);
    const p = c && propsFor(c, mediaOf(c.mediaId)).find((x) => !x.path && x.keys.some((k) => c.keyframes?.[k]?.length));
    if (p) pick = { id: c.id, prop: p.id };
  }
  const graphClip = pick && comp.clips.find((c) => c.id === pick.id);
  const graphProp = graphClip && propsFor(graphClip, mediaOf(graphClip.mediaId)).find((p) => p.id === pick.prop && !p.path);
  const graphBox = graphClip?.box || { x: 0, y: 0, w: 1, h: 1 };
  const graphFrame = { W, H, fps, rx: (graphBox.x + graphBox.w / 2) * W, ry: (graphBox.y + graphBox.h / 2) * H };

  const ram = useRamPreview();
  const step = tickStep(pps, fps);
  const ticks = [];
  for (let t = Math.ceil(viewStart / step) * step; t <= viewStart + span + 1e-6; t += step) ticks.push(t);
  const wa = comp.root ? doc.workArea : null;

  return (
    <div className="ae-tl" ref={rootRef} onWheel={onWheel} data-compact={compact || undefined} data-touch={mobile || undefined}>
      <div className="ae-toolbar">
        {!comp.root && (
          <button type="button" className="ae-back" onClick={() => S().setCompPath(path.slice(0, -1))} title={`Back to ${comp.chain[comp.chain.length - 2].name} (Esc / Alt+↑)`}>
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" /><span className="truncate">{useStudio.getState().compReturn && comp.chain.length === 2 ? 'Back to editor' : `Back to ${comp.chain[comp.chain.length - 2].name}`}</span>
          </button>
        )}
        <nav className="ae-crumbs" aria-label="Compositions" data-nested={!comp.root || undefined}>
          {comp.chain.map((c, i) => (
            <span key={c.id || 'root'} className="flex items-center gap-1 min-w-0">
              {i > 0 && <ChevronRight className="w-3 h-3 shrink-0 opacity-50" />}
              <button type="button" className="ae-crumb" aria-current={i === comp.chain.length - 1 || undefined} onClick={() => S().setCompPath(path.slice(0, i))} title={i ? 'Open this composition' : 'The project composition'}>
                <Layers2 className="w-3 h-3 shrink-0" /><span className="truncate">{c.name}</span>
              </button>
            </span>
          ))}
        </nav>
        <CompTimecode comp={comp} fps={fps} />
        <div className="ae-search">
          <Search className="w-3.5 h-3.5 shrink-0 opacity-60" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search properties" aria-label="Search layer properties" />
          {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X className="w-3 h-3" /></button>}
        </div>
        <span className="flex-1" />
        {/* create: new layers, effects, data, precompose */}
        <div className="ae-tgroup" role="group" aria-label="Create">
          <button type="button" className="ae-ticon" data-menu aria-label="New layer" onClick={(e) => openMenu(e, [
            ...NEW_LAYERS.map(([k, label]) => (k === 'light' ? { label, items: LIGHT_TYPES.map(([lt, ll]) => ({ label: ll, onClick: () => addLayer('light', lt) })) } : { label, onClick: () => addLayer(k) })),
            '-',
            { label: 'From template', items: (S().prefs.mogrts || []).length ? S().prefs.mogrts.map((t) => ({ label: t.name, onClick: () => insertTemplate(t) })) : [{ label: 'No templates yet: right-click a pre-comp → Save as Motion Graphics template', disabled: true }] },
          ])} title="New layer">
            <Plus className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="ae-ticon" data-menu aria-label="Effects and presets" onClick={(e) => effectBrowser(e, selLayers())} title="Effects & Presets: search effects and presets for the selected layers">
            <Sparkles className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="ae-ticon" data-menu aria-label="Data files" onClick={(e) => openMenu(e, dataMenu())} title={`Data files (CSV / JSON) for data-driven animation: charts, scoreboards, counters${sources.length ? ` · ${sources.length} loaded` : ''}`}>
            <Database className="w-3.5 h-3.5" />{sources.length > 0 && <span className="ae-tbadge">{sources.length}</span>}
          </button>
          <button type="button" className="ae-ticon" aria-label="Precompose" onClick={doPrecompose} disabled={!compSel.length} title="Precompose the selected layers (Ctrl+Shift+C)">
            <Layers2 className="w-3.5 h-3.5" />
          </button>
        </div>
        {/* animate: tracking, templates, curves */}
        <div className="ae-tgroup" role="group" aria-label="Animate">
          <button type="button" className="ae-ticon" data-menu aria-label="Tracker and AI" onClick={(e) => openMenu(e, trackMenu(selLayers()))} title="Tracker & AI: motion tracking, corner pin, stabilizer, face tracking, Roto Brush (all on this device)">
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          {owner && (
            <button type="button" className="ae-ticon" data-menu aria-label="Essential Graphics" onClick={(e) => openMenu(e, essentialsMenu())} title={`Essential Graphics (${essentialsOf(owner).length}): the controls this composition shows when it's used as a template`}>
              <SlidersHorizontal className="w-3.5 h-3.5" />{essentialsOf(owner).length > 0 && <span className="ae-tbadge">{essentialsOf(owner).length}</span>}
            </button>
          )}
          <button type="button" className="ae-ticon" aria-label="Graph Editor" aria-pressed={graph} onClick={() => setGraph((g) => !g)} title="Graph Editor (Shift+F3)">
            <LineChart className="w-3.5 h-3.5" />
          </button>
          {graph && (
            <button type="button" className="ae-ticon" aria-label={graphMode === 'value' ? 'Value graph' : 'Speed graph'} onClick={() => setGraphMode((m) => (m === 'value' ? 'speed' : 'value'))} title={`${graphMode === 'value' ? 'Value graph' : 'Speed graph'}: click to show the ${graphMode === 'value' ? 'speed' : 'value'} graph`}>
              {graphMode === 'value' ? <TrendingUp className="w-3.5 h-3.5" /> : <Gauge className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
        {/* render: preview cache, motion blur, colour depth */}
        <div className="ae-tgroup" role="group" aria-label="Render">
          <button type="button" className="ae-ticon" aria-label="RAM preview" aria-pressed={ram.building && !ram.auto} onClick={() => (ram.building && !ram.auto ? cancelRamPreview() : ramPreview())}
            onContextMenu={(e) => openMenu(e, [
              { label: 'Purge preview cache', onClick: clearRamPreview },
              '-',
              ...[['auto', 'Cache when idle: heavy timelines only'], ['always', 'Cache when idle: always'], ['off', 'Cache when idle: off']].map(([v, l]) => ({ label: `${cacheSettings().mode === v ? '✓  ' : '    '}${l}`, onClick: () => setCacheSettings({ mode: v }) })),
            ])}
            title={`RAM preview (Numpad 0): render the work area ahead, then play it in real time. ${ram.frames.size ? `${ram.frames.size} frames cached (${Math.round(ram.bytes / 1048576)} MB). ` : ''}${ram.building && ram.auto ? 'Caching in the background… ' : ''}Right-click to purge or for idle caching.`}>
            <Zap className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="ae-ticon" aria-label="Motion blur" aria-pressed={!!doc.settings.motionBlur} onClick={() => S().commit((d) => (d.settings.motionBlur = !d.settings.motionBlur))}
            onContextMenu={(e) => openMenu(e, [90, 180, 270, 360].map((a) => ({ label: `${(doc.settings.shutterAngle ?? 180) === a ? '✓  ' : '    '}Shutter angle ${a}°`, onClick: () => S().commit((d) => (d.settings.shutterAngle = a)) })))}
            title={`Motion blur for layers with their motion blur switch on (shutter ${doc.settings.shutterAngle ?? 180}°, right-click to change)`}>
            <Wind className="w-3.5 h-3.5" />
          </button>
          <button type="button" className="ae-ticon ae-bpc" aria-label={`Colour depth ${doc.settings.bitDepth || 8} bits per channel`} data-hi={(doc.settings.bitDepth || 8) > 8 || undefined} onClick={() => S().commit((d) => (d.settings.bitDepth = { 8: 16, 16: 32, 32: 8 }[d.settings.bitDepth || 8]))} title={`Colour depth: ${doc.settings.bitDepth || 8} bits per channel. Click to cycle 8 → 16 → 32 (float, for glows past white)`}>
            {doc.settings.bitDepth || 8}
          </button>
        </div>
        {trackPick?.ids?.length > 0 && (
          <span className="ae-brushbar" role="toolbar" aria-label="3D track points">
            <span className="ae-brush-lbl">{trackPick.ids.length} track point{trackPick.ids.length === 1 ? '' : 's'}: create</span>
            {[['null', 'Null'], ['text', 'Text'], ['solid', 'Solid']].map(([k, l]) => (
              <button key={k} type="button" className="ae-tbtn" onClick={() => createAtTrackPoints(trackPick.clipId, k)} title={trackPick.ids.length >= 3 ? 'Lies flat on the plane through the picked points' : 'Pick 3 or more points to lie it on their surface'}>{l}</button>
            ))}
            <button type="button" className="ae-ticon" onClick={() => useStudio.setState({ trackPick: null })} title="Clear the picked points"><X className="w-3.5 h-3.5" /></button>
          </span>
        )}
        {canvasTool?.type === 'puppet' && (
          <span className="ae-brushbar" role="toolbar" aria-label="Puppet">
            <span className="ae-brush-lbl">New pins:</span>
            <button type="button" className="ae-pick" onClick={(e) => openMenu(e, PIN_TYPES.map(([t, l]) => ({ label: `${(canvasTool.pinType || 'position') === t ? '✓  ' : '    '}${l}`, onClick: () => S().setCanvasTool({ ...S().canvasTool, pinType: t }) })))}>
              {PIN_TYPES.find(([t]) => t === (canvasTool.pinType || 'position'))?.[1].split(' (')[0]}
            </button>
            <span className="ae-brush-lbl">Drag: move · Shift+drag: turn · Ctrl+drag: scale · Alt+click: remove</span>
            <button type="button" className="ae-tbtn" onClick={() => S().setCanvasTool(null)}>Done</button>
          </span>
        )}
        {brush && (
          <span className="ae-brushbar" role="toolbar" aria-label="Paint">
            {[['brush', Brush, 'Brush'], ['eraser', Eraser, 'Eraser'], ['clone', Stamp, 'Clone stamp (Alt+click sets the source)']].map(([id, Icon, title]) => (
              <button key={id} type="button" className="ae-ticon" aria-pressed={brush.tool === id} title={title} onClick={() => setBrush({ tool: id })}><Icon className="w-3.5 h-3.5" /></button>
            ))}
            {brush.tool === 'brush' && <input type="color" className="ae-color" value={brush.color} onChange={(e) => setBrush({ color: e.target.value })} aria-label="Brush color" />}
            <span className="ae-brush-lbl">Size</span>
            <Scrub value={brush.size} units={{ to: (v) => v, from: (d) => Math.max(1, Math.min(600, d)), step: 0.5, suffix: ' px' }} onChange={(v) => setBrush({ size: v })} />
            <span className="ae-brush-lbl">Opacity</span>
            <Scrub value={brush.opacity} units={{ to: (v) => v * 100, from: (d) => Math.max(0.05, Math.min(1, d / 100)), step: 0.5, suffix: '%' }} onChange={(v) => setBrush({ opacity: v })} />
            <button type="button" className="ae-pick" onClick={(e) => openMenu(e, [
              { label: `${!brush.single ? '✓  ' : '    '}Constant (from the playhead on)`, onClick: () => setBrush({ single: false }) },
              { label: `${brush.single ? '✓  ' : '    '}Single frame (frame-by-frame paint)`, onClick: () => setBrush({ single: true }) },
              '-',
              ...[0, 0.5, 1, 2].map((s) => ({ label: `${(brush.writeOn || 0) === s ? '✓  ' : '    '}${s ? `Write on over ${s} s` : 'Appear at once'}`, onClick: () => setBrush({ writeOn: s }) })),
            ])}>{brush.single ? 'Single frame' : 'Constant'}{brush.writeOn ? ` · write on ${brush.writeOn}s` : ''}</button>
            <button type="button" className="ae-tbtn" onClick={() => S().setCanvasTool(null)}>Done</button>
          </span>
        )}
        {comp.clips.some((c) => c.threeD || ['camera', 'light', 'model'].includes(c.kind)) && (
          <div className="ae-tgroup" role="group" aria-label="3D camera">
            <button type="button" className="ae-ticon" data-menu aria-label="3D view" title={`3D view: ${VIEWS.find(([k]) => k === view3d.kind)?.[1] || 'Active Camera'} (the export always uses the active camera)`} onClick={(e) => openMenu(e, VIEWS.map(([k, l]) => ({ label: `${view3d.kind === k ? '✓  ' : '    '}${l}`, onClick: () => S().setPref('view3d', { ...view3d, kind: k }) })))}>
              <Camera className="w-3.5 h-3.5" />
            </button>
            {[['orbit', Orbit, 'Orbit camera (drag in the viewer)'], ['track', Move, 'Track XY camera (drag in the viewer)'], ['dolly', ArrowUpDown, 'Track Z camera: dolly in and out (drag up / down in the viewer)']].map(([mode, Icon, title]) => (
              <button key={mode} type="button" className="ae-ticon" aria-label={title} aria-pressed={canvasTool?.type === 'camera3d' && canvasTool.mode === mode} title={title}
                onClick={() => S().setCanvasTool(canvasTool?.type === 'camera3d' && canvasTool.mode === mode ? null : { type: 'camera3d', mode })}>
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>
        )}
        {/* view: what the timeline shows, scripts */}
        <div className="ae-tgroup" role="group" aria-label="View">
          <button type="button" className="ae-ticon" aria-label={hideShy ? 'Show shy layers' : 'Hide shy layers'} aria-pressed={hideShy} onClick={() => setHideShy((v) => !v)} title={hideShy ? 'Show shy layers' : 'Hide shy layers'}>
            <Ghost className="w-3.5 h-3.5" />
          </button>
          {comp.root && (
            <button type="button" className="ae-ticon" aria-label="Magnetic main track" aria-pressed={!!doc.settings.magnetic} onClick={() => S().commit((d) => (d.settings.magnetic = !d.settings.magnetic))} title={doc.settings.magnetic ? 'Magnetic main track is on: its footage stays packed at the bottom. Click to move it freely.' : 'Magnetic main track is off'}>
              <Magnet className="w-3.5 h-3.5" />
            </button>
          )}
          {wa && (
            <button type="button" className="ae-ticon" aria-label="Clear work area" aria-pressed onClick={() => S().commit((d) => setWorkArea(d, null))} title="Work area is set: click to preview and play the whole composition again">
              <TimerReset className="w-3.5 h-3.5" />
            </button>
          )}
          <button type="button" className="ae-ticon" aria-label="Scripts" onClick={() => setScriptsOpen(true)} title="Scripts: automate the editor with JavaScript (runs sandboxed)">
            <Terminal className="w-3.5 h-3.5" />
          </button>
        </div>
        {/* zoom */}
        <div className="ae-tgroup" role="group" aria-label="Zoom">
          <button type="button" className="ae-ticon" aria-label="Zoom out" onClick={() => setView((v) => ({ ...v, zoom: Math.max(1, v.zoom / 1.5) }))} title="Zoom out (Alt + wheel)"><ZoomOut className="w-3.5 h-3.5" /></button>
          <input type="range" className="st-range ae-zoom" min={0} max={1} step={0.001} value={Math.log(view.zoom) / Math.log(400)} onChange={(e) => {
            const zoom = Math.pow(400, Number(e.target.value));
            const centre = viewStart + span / 2;
            setView({ zoom, start: Math.max(0, centre - comp.duration / zoom / 2) });
          }} aria-label="Timeline zoom" />
          <button type="button" className="ae-ticon" aria-label="Zoom in" onClick={() => setView((v) => ({ zoom: Math.min(400, v.zoom * 1.5), start: Math.max(0, compTime() - comp.duration / Math.min(400, v.zoom * 1.5) / 2) }))} title="Zoom in (Alt + wheel)"><ZoomIn className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      <div className="ae-head">
        <div className="ae-cols" style={{ width: outlineW }}>
          <span title="Video / Solo / Lock" className="ae-col-sw"><Eye className="w-3 h-3" /><Headphones className="w-3 h-3 opacity-0" /><Lock className="w-3 h-3" /></span>
          <span className="ae-col-num">#</span>
          <span className="ae-col-name">Layer name</span>
          <span className="ae-col-sw2" title="Shy / Effects / Motion blur / 3D layer"><Ghost className="w-3 h-3" /><Sparkles className="w-3 h-3" /><Wind className="w-3 h-3" /><Box className="w-3 h-3" /></span>
          <span className="ae-col-mode">Mode</span>
          <span className="ae-col-mat">TrkMat</span>
          <span className="ae-col-parent">Parent &amp; Link</span>
          <OutlineResizer width={outlineW} />
        </div>
        <div ref={laneRef} className="ae-ruler" onPointerDown={onRulerDown}>
          {ticks.map((t) => (
            <span key={t.toFixed(5)} className="ae-tick" style={{ left: xOf(t) }}>{formatTime(t, fps, step < 1)}</span>
          ))}
          {comp.root && doc.markers.map((m) => (
            <span key={m.id} className="ae-marker" style={{ left: xOf(m.time), color: m.color }} title={m.label} onPointerDown={(e) => { e.stopPropagation(); seekComp(m.time); }} />
          ))}
          {comp.root && (
            <div className="ae-wa" data-set={!!wa || undefined} style={{ left: xOf(wa?.start ?? 0), width: Math.max(4, ((wa?.end ?? comp.duration) - (wa?.start ?? 0)) * pps) }} onPointerDown={(e) => onWorkAreaDown(e, 'move')} title="Work area (B / N): previews play only this part">
              <span className="ae-wa-h start" onPointerDown={(e) => onWorkAreaDown(e, 'start')} />
              <span className="ae-wa-h end" onPointerDown={(e) => onWorkAreaDown(e, 'end')} />
            </div>
          )}
          {/* render bar: green rendered (RAM preview), red / yellow needs rendering, grey plays live */}
          {comp.root && <RenderBar xOf={xOf} />}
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
            : r.type === 'expr' ? <ExprRow key={`${r.layer.clip.id}:${r.prop.id}:expr`} clip={r.layer.clip} prop={r.prop} ctx={ctx} />
            : <PropRow key={`${r.layer.clip.id}:${r.prop.id}`} clip={r.layer.clip} prop={r.prop} ctx={ctx} />))}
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

// the layer outline's fixed columns plus a minimum name column: 12 pad + 48 + 30 + 60 + 72 + 92 + 70 + 110 + 7 gaps x 4 + border
const OUTLINE_MIN = 530;

function OutlineResizer({ width }) {
  return (
    <span
      className="ae-col-resize"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const x0 = e.clientX;
        const move = (ev) => useStudio.setState((s) => ({ prefs: { ...s.prefs, compOutlineW: Math.max(OUTLINE_MIN, Math.min(900, width + ev.clientX - x0)) } }));
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          S().setPref('compOutlineW', S().prefs.compOutlineW);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

function CompTimecode({ comp, fps }) {
  const t = useStudio((s) => toCompTime(comp, s.time));
  return <span className="ae-timecode" title="Current time in this composition">{formatTime(Math.max(0, t), fps)}</span>;
}

function CtiHead({ comp, xOf }) {
  const t = useStudio((s) => toCompTime(comp, s.time));
  return <span className="ae-cti-head" style={{ left: xOf(t) }} />;
}

function Cti({ comp, xOf, left }) {
  const t = useStudio((s) => toCompTime(comp, s.time));
  const x = xOf(t);
  if (x < 0) return null;
  return <div className="ae-cti" style={{ left: left + x }} />;
}

function LayerRow({ row, ctx }) {
  const { layer, twirled } = row;
  const { clip } = layer;
  const { comp, layers, selection, outlineW, xOf, pps } = ctx;
  const selected = selection.includes(clip.id);
  const Icon = KIND_ICONS[clip.kind] || Film;
  const color = clip.label || KIND_COLORS[clip.kind] || '#555';
  const parent = clip.parentId && comp.clips.find((c) => c.id === clip.parentId);
  const matte = clip.matte && comp.clips.find((c) => c.id === clip.matte.id);
  const nameOf = (c) => `${layers.find((l) => l.clip.id === c.id)?.index ?? '?'}. ${c.name || c.kind}`;
  const audio = clip.kind === 'audio';
  const S2 = useStudio.getState;

  const twirl = (e) => {
    e.stopPropagation();
    ctx.setOpen((o) => ({ ...o, [clip.id]: o[clip.id] ? undefined : 'all' }));
  };
  const modeMenu = (e) =>
    openMenu(e, [
      ...BLEND_MODES.map(([v, l]) => ({ label: `${(clip.blend || 'normal') === v ? '✓  ' : '    '}${l}`, onClick: () => commitComp(ctx.path, (cd) => (cd.clips.find((x) => x.id === clip.id).blend = v)) })),
      '-',
      { label: `${clip.preserve ? '✓  ' : '    '}Preserve underlying transparency`, onClick: () => ctx.toggleSwitch(clip, 'preserve') },
    ]);
  const matteMenu = (e) => {
    const i = layers.findIndex((l) => l.clip.id === clip.id);
    const above = layers[i - 1]?.clip;
    const others = layers.filter((l) => l.clip.id !== clip.id && l.clip.kind !== 'audio');
    openMenu(e, [
      { label: `${!clip.matte ? '✓  ' : '    '}No track matte`, onClick: () => commitComp(ctx.path, (cd) => setMatte(cd, clip.id, null)) },
      ...MATTE_MODES.map(([m, l]) => ({
        label: `${clip.matte?.mode === m ? '✓  ' : '    '}${l}`,
        disabled: !clip.matte && !above,
        onClick: () => commitComp(ctx.path, (cd) => setMatte(cd, clip.id, clip.matte?.id || above?.id, m)),
      })),
      others.length > 0 && '-',
      others.length > 0 && {
        label: 'Matte layer',
        items: others.map((l) => ({ label: `${clip.matte?.id === l.clip.id ? '✓  ' : '    '}${nameOf(l.clip)}`, onClick: () => commitComp(ctx.path, (cd) => setMatte(cd, clip.id, l.clip.id, clip.matte?.mode)) })),
      },
    ]);
  };
  const parentMenu = (e) => {
    const others = layers.filter((l) => l.clip.id !== clip.id && l.clip.kind !== 'audio');
    const ids = S2().selection.includes(clip.id) ? S2().selection.filter((id) => comp.clips.some((c) => c.id === id)) : [clip.id];
    openMenu(e, [
      { label: `${!clip.parentId ? '✓  ' : '    '}None`, onClick: () => ctx.linkParent(ids, null) },
      '-',
      ...others.map((l) => ({ label: `${clip.parentId === l.clip.id ? '✓  ' : '    '}${nameOf(l.clip)}`, onClick: () => ctx.linkParent(ids.filter((id) => id !== l.clip.id), l.clip.id) })),
    ]);
  };

  const left = xOf(clip.start);
  const width = Math.max(2, clip.duration * pps);
  return (
    <div className={`ae-row layer ${selected ? 'sel' : ''} ${clip.hidden ? 'off' : ''}`} data-layer={clip.id} data-layer-row={clip.id} onContextMenu={(e) => ctx.layerMenu(e, layer)}>
      <div className="ae-cell" style={{ width: outlineW }}>
        <span className="ae-col-sw">
          {!audio ? (
            <button type="button" className="ae-sw" aria-pressed={!clip.hidden} onClick={() => ctx.toggleSwitch(clip, 'hidden')} title={clip.hidden ? 'Show the layer' : 'Hide the layer (video switch)'}>
              {clip.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            </button>
          ) : <span className="ae-sw" />}
          <button type="button" className="ae-sw solo" aria-pressed={!!clip.solo} onClick={() => ctx.toggleSwitch(clip, 'solo')} title="Solo: show only soloed layers">
            <span className="ae-dot" />
          </button>
          <button type="button" className="ae-sw" aria-pressed={!!clip.locked} onClick={() => ctx.toggleSwitch(clip, 'locked')} title={clip.locked ? 'Unlock' : 'Lock'}>
            {clip.locked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3 opacity-30" />}
          </button>
        </span>
        <span className="ae-col-num">
          <span className="ae-label" style={{ background: color }} />
          {layer.index}
        </span>
        <span className="ae-col-name" onPointerDown={(e) => ctx.startReorder(e, layer)} onDoubleClick={() => (clip.kind === 'compound' ? ctx.openComp(clip.id) : ctx.rename(clip))} title={clip.kind === 'compound' ? 'Double-click to open the composition; drag to restack' : 'Double-click to rename; drag to restack'}>
          <button type="button" className="ae-twirl" onPointerDown={(e) => e.stopPropagation()} onClick={twirl} aria-expanded={twirled} aria-label="Show properties">
            {twirled ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
          <Icon className="w-3.5 h-3.5 shrink-0 opacity-70" />
          <span className="truncate">{clip.name || clip.kind}</span>
          {clip.guide && <span className="ae-badge" title="Guide layer: not exported">guide</span>}
          {layer.track.main && comp.magnetic && <span className="ae-badge" title="On the magnetic main track">main</span>}
        </span>
        <span className="ae-col-sw2">
          <button type="button" className="ae-sw" aria-pressed={!!clip.shy} onClick={() => ctx.toggleSwitch(clip, 'shy')} title="Shy: hide from the timeline when shy layers are hidden">
            <Ghost className={`w-3 h-3 ${clip.shy ? '' : 'opacity-25'}`} />
          </button>
          {!audio ? (
            <>
              <button type="button" className="ae-sw" aria-pressed={!clip.fxOff} disabled={!clip.effects?.length} onClick={() => ctx.toggleSwitch(clip, 'fxOff')} title={clip.fxOff ? 'Turn effects on' : 'Turn effects off'}>
                <Sparkles className={`w-3 h-3 ${clip.effects?.length && !clip.fxOff ? '' : 'opacity-25'}`} />
              </button>
              <button type="button" className="ae-sw" aria-pressed={!!clip.motionBlur} onClick={() => ctx.toggleSwitch(clip, 'motionBlur')} title={clip.motionBlur ? 'Motion blur on (needs the motion blur switch in the toolbar too)' : 'Motion blur'}>
                <Wind className={`w-3 h-3 ${clip.motionBlur ? '' : 'opacity-25'}`} />
              </button>
              {['camera', 'light', 'model'].includes(clip.kind) ? <span className="ae-sw" title="Always 3D"><Box className="w-3 h-3 opacity-60" /></span> : (
                <button type="button" className="ae-sw" aria-pressed={!!clip.threeD} onClick={() => ctx.toggleSwitch(clip, 'threeD')} title={clip.threeD ? '3D layer: click to make it 2D' : '3D layer switch: gives the layer depth (Z), X / Y rotation, and lets cameras and lights see it'}>
                  <Box className={`w-3 h-3 ${clip.threeD ? '' : 'opacity-25'}`} />
                </button>
              )}
            </>
          ) : <span className="ae-sw" />}
        </span>
        {!audio ? (
          <>
            <button type="button" className="ae-col-mode ae-pick" onClick={modeMenu} title="Blending mode">
              {clip.preserve ? 'T · ' : ''}{BLEND_MODES.find(([v]) => v === (clip.blend || 'normal'))?.[1] || 'Normal'}
            </button>
            <button type="button" className="ae-col-mat ae-pick" onClick={matteMenu} title={matte ? `Track matte from ${matte.name || matte.kind}` : 'Track matte'}>
              {clip.matte ? MATTE_MODES.find(([m]) => m === clip.matte.mode)?.[1].replace(' matte', '').replace('inverted', 'inv.') : 'None'}
            </button>
            <span className="ae-col-parent">
              <button type="button" className="ae-whip-btn" onPointerDown={(e) => ctx.startWhip(e, clip)} title="Pick whip: drag onto a layer to make it this layer's parent">
                <Link2 className="w-3 h-3" />
              </button>
              <button type="button" className="ae-pick flex-1 min-w-0" onClick={parentMenu} title="Parent layer">
                <span className="truncate">{parent ? nameOf(parent) : 'None'}</span>
              </button>
            </span>
          </>
        ) : <span className="flex-1" />}
      </div>
      <div className="ae-lane">
        <div
          className={`ae-bar ${selected ? 'sel' : ''} ${clip.locked ? 'locked' : ''}`}
          style={{ left, width, '--c': color }}
          onPointerDown={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            const edge = e.clientX - r.left < 6 ? 'start' : r.right - e.clientX < 6 ? 'end' : 'body';
            ctx.onBarDown(e, layer, edge);
          }}
          onDoubleClick={() => (clip.kind === 'compound' ? ctx.openComp(clip.id) : clip.kind === 'text' && ctx.comp.root ? editTextOnCanvas(clip.id) : undefined)}
        >
          <span className="ae-bar-name">{clip.name || clip.kind}</span>
        </div>
      </div>
    </div>
  );
}

function PropRow({ clip, prop, ctx }) {
  if (prop.groupHeader) return <EffectsGroupRow clip={clip} prop={prop} ctx={ctx} />;
  if (prop.header) return <EffectHeader clip={clip} prop={prop} ctx={ctx} />;
  if (prop.static) return <StaticParam clip={clip} prop={prop} ctx={ctx} />;
  return <ValueRow clip={clip} prop={prop} ctx={ctx} />;
}

/** An effect's title row: on / off, name, and its menu (reset, reorder, duplicate, delete). */
function EffectHeader({ clip, prop, ctx }) {
  const { path, outlineW } = ctx;
  const e = prop.effect;
  const run = (fn) => commitComp(path, fn);
  const menu = (ev) => openMenu(ev, [
    { label: 'Reset', onClick: () => run((cd) => resetEffect(cd, clip.id, e.id)) },
    { label: 'Duplicate', onClick: () => run((cd) => duplicateEffect(cd, clip.id, e.id)) },
    { label: 'Move up', disabled: clip.gfx[0]?.id === e.id, onClick: () => run((cd) => moveEffect(cd, clip.id, e.id, -1)) },
    { label: 'Move down', disabled: clip.gfx[clip.gfx.length - 1]?.id === e.id, onClick: () => run((cd) => moveEffect(cd, clip.id, e.id, 1)) },
    '-',
    { label: 'Delete effect', danger: true, onClick: () => run((cd) => removeEffect(cd, clip.id, e.id)) },
  ]);
  const folded = !!ctx.fold[e.id];
  // keyframes of the whole effect, shown on its title row while it is folded
  const animated = Object.keys(clip.keyframes || {}).filter((k) => k.startsWith(`gfx.${e.id}.`) && clip.keyframes[k]?.length).length;
  return (
    <div className="ae-row prop fxhead" data-off={e.enabled === false || undefined} onContextMenu={menu}>
      <div className="ae-cell prop" style={{ width: outlineW }}>
        <span className="ae-prop-indent" style={{ width: 34 }} />
        <button type="button" className="ae-twirl" onClick={() => ctx.toggleFold(e.id)} aria-expanded={!folded} aria-label={folded ? `Show ${prop.label} settings` : `Hide ${prop.label} settings`}>
          {folded ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
        <button type="button" className="ae-sw" aria-pressed={e.enabled !== false} onClick={() => run((cd) => setEffect(cd, clip.id, e.id, { enabled: e.enabled === false }))} title={e.enabled === false ? 'Turn the effect on' : 'Turn the effect off'}>
          <Sparkles className={`w-3 h-3 ${e.enabled === false ? 'opacity-25' : ''}`} />
        </button>
        <span className="ae-fx-num">{prop.index}</span>
        <span className="ae-fx-name" title={prop.label} onDoubleClick={() => ctx.toggleFold(e.id)}>{prop.label}</span>
        {animated > 0 && <span className="ae-fx-badge" title={`${animated} animated setting${animated === 1 ? '' : 's'}`}>◆ {animated}</span>}
        <span className="flex-1" />
        <button type="button" className="ae-pick" onClick={() => run((cd) => resetEffect(cd, clip.id, e.id))} title="Reset the effect">Reset</button>
        <button type="button" className="ae-pick" onClick={menu} title="Reset, reorder, duplicate or delete">•••</button>
      </div>
      <div className="ae-lane" />
    </div>
  );
}

/** The "Effects" row of a layer: folds all its effects away, and adds more. */
function EffectsGroupRow({ clip, prop, ctx }) {
  const { outlineW } = ctx;
  const folded = !!ctx.fold[`${clip.id}:group`];
  return (
    <div className="ae-row prop fxgroup">
      <div className="ae-cell prop" style={{ width: outlineW }}>
        <span className="ae-prop-indent" style={{ width: 22 }} />
        <button type="button" className="ae-twirl" onClick={() => ctx.toggleFold(`${clip.id}:group`)} aria-expanded={!folded} aria-label={folded ? 'Show effects' : 'Hide effects'}>
          {folded ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
        </button>
        <span className="ae-fx-group">Effects</span>
        <span className="ae-fx-count">{prop.count}</span>
        <span className="flex-1" />
        <button type="button" className="ae-pick" onClick={(e) => ctx.effectBrowser(e, [clip.id])} title="Add an effect to this layer">+ Add</button>
      </div>
      <div className="ae-lane" />
    </div>
  );
}

/** A parameter that isn't keyframed: colour, menu, checkbox or layer. */
function StaticParam({ clip, prop, ctx }) {
  const { path, outlineW, layers } = ctx;
  // an effect parameter, or a setting kept on the clip (3D material, camera, light)
  const p = prop.field || prop.param, e = prop.effect;
  const v = prop.field ? clip[p.obj]?.[p.key] ?? p.defaults?.[p.key] : e.params[p.key];
  const set = prop.field
    ? (value) => commitComp(path, (cd) => {
      const c = cd.clips.find((x) => x.id === clip.id);
      if (c) c[p.obj] = { ...(c[p.obj] || {}), [p.key]: value };
    }, `${p.obj}.${p.key}`)
    : (value) => commitComp(path, (cd) => setEffect(cd, clip.id, e.id, { params: { [p.key]: value } }), `gfx.${e.id}.${p.key}`);
  let control = null;
  if (p.type === 'curve') {
    return (
      <div className="ae-row prop" style={{ height: 'auto' }}>
        <div className="ae-cell prop" style={{ width: outlineW, alignItems: 'flex-start', padding: '6px' }}>
          <span className="ae-prop-indent" style={{ width: 80 }} />
          <CurveEditor value={v} onChange={(curve) => set(curve)} />
        </div>
        <div className="ae-lane" />
      </div>
    );
  }
  if (p.type === 'value') control = <Scrub value={Number(v) || 0} units={{ to: (x) => x, from: (d) => Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, d)), step: p.step || 0.5 }} onChange={(x) => set(x)} />;
  else if (p.type === 'gradient') control = <PaintButton value={v} onChange={set} label={p.label} allowNone={false} width={110} height={14} />;
  else if (p.type === 'color') control = <input type="color" className="ae-color" value={v || '#000000'} onChange={(ev) => set(ev.target.value)} aria-label={p.label} />;
  else if (p.type === 'checkbox') control = <label className="ae-check"><input type="checkbox" checked={!!v} onChange={(ev) => set(ev.target.checked ? 1 : 0)} />{v ? 'On' : 'Off'}</label>;
  else if (p.type === 'select') {
    control = (
      <button type="button" className="ae-pick" onClick={(ev) => openMenu(ev, p.options.map(([ov, ol]) => ({ label: `${ov === v ? '✓  ' : '    '}${ol}`, onClick: () => set(ov) })))}>
        {p.options.find(([ov]) => ov === v)?.[1] || p.options[0][1]}
      </button>
    );
  } else if (p.type === 'layer') {
    const others = layers.filter((l) => l.clip.id !== clip.id && l.clip.kind !== 'audio');
    const cur = others.find((l) => l.clip.id === v);
    control = (
      <button type="button" className="ae-pick" onClick={(ev) => openMenu(ev, [{ label: `${!v ? '✓  ' : '    '}None`, onClick: () => set(null) }, '-', ...others.map((l) => ({ label: `${v === l.clip.id ? '✓  ' : '    '}${l.index}. ${l.clip.name || l.clip.kind}`, onClick: () => set(l.clip.id) }))])}>
        {cur ? `${cur.index}. ${cur.clip.name || cur.clip.kind}` : 'None'}
      </button>
    );
  }
  return (
    <div className="ae-row prop">
      <div className="ae-cell prop" style={{ width: outlineW }}>
        <span className="ae-prop-indent" style={{ width: 86 }} />
        <span className="ae-prop-label">{p.label}</span>
        <span className="ae-prop-values">{control}</span>
      </div>
      <div className="ae-lane" />
    </div>
  );
}

function ValueRow({ clip, prop, ctx }) {
  const { comp, path, W, H, fps, outlineW, xOf, keySel } = ctx;
  const ct = useStudio((s) => toCompTime(comp, s.time));
  const lt = Math.max(0, Math.min(clip.duration, ct - clip.start));
  const animated = prop.keys.some((k) => clip.keyframes?.[k]?.length);
  const times = keyTimes(clip, prop);
  const onKey = times.some((t) => Math.abs(t - lt) < 1 / 120);
  const prev = [...times].reverse().find((t) => t < lt - 1e-4);
  const next = times.find((t) => t > lt + 1e-4);
  const box = clip.box || { x: 0, y: 0, w: 1, h: 1 };
  const frame = { W, H, fps, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H };
  const expr = clip.expr?.[prop.id];
  const exprOn = !!expr?.code && expr.on !== false;
  const inGraph = ctx.graphSel?.id === clip.id && ctx.graphSel?.prop === prop.id;

  const setValue = (key, v, mode) => {
    if (clip.locked) return;
    if (mode === 'start') S().checkpoint();
    const fn = (cd) => ops.setAnimated(cd, clip.id, key, v, lt);
    if (mode === 'commit') commitComp(path, fn);
    else mutateComp(path, fn);
  };

  return (
    <div className="ae-row prop" data-prop-ref={clip.id} data-prop-id={prop.id}>
      <div className="ae-cell prop" style={{ width: outlineW }}>
        <span className="ae-prop-indent" style={prop.indent ? { width: 64 } : undefined} />
        <button
          type="button"
          className="ae-stopwatch"
          aria-pressed={animated}
          disabled={clip.locked}
          onClick={(e) => commitComp(path, (cd) => (e.altKey && !prop.path && !prop.paint && prop.param?.type !== 'point' ? setExpression(cd, clip.id, prop.id, expr ? null : {}) : toggleStopwatch(cd, clip.id, prop.keys, lt)))}
          title={animated ? 'Stop animating (removes the keyframes). Alt+click: expression' : 'Animate: add a keyframe here. Alt+click: expression'}
        >
          <Timer className="w-3 h-3" />
        </button>
        <span className="ae-prop-label" data-graph={inGraph || undefined} onClick={() => (prop.path ? (S().select([clip.id]), S().setActiveMask({ clipId: clip.id, maskId: prop.mask.id })) : prop.paint ? undefined : ctx.setGraphSel({ id: clip.id, prop: prop.id }))} onContextMenu={(e) => ctx.propMenu(e, clip, prop)} title="Click: show in the Graph Editor. Right-click: expression and more">
          {expr && <Equal className="w-3 h-3 inline -mt-px mr-0.5" style={{ color: exprOn ? '#ff6b6b' : 'var(--s-faint)' }} />}{prop.label}
        </span>
        <span className="ae-prop-values">
          {prop.sourceText ? <span className="ae-src-text" title="Alt+click the stopwatch to drive the text with an expression">{(exprOn ? exprText(clip, lt) : null) ?? clip.text?.content ?? ''}</span> : prop.path ? <MaskControls clip={clip} mask={prop.mask} ctx={ctx} /> : prop.paint ? (
            <PaintButton value={valueAt(clip, prop.keys[0], lt)} label={prop.label} allowNone={prop.keys[0] === 'shape.fill'} width={44} height={14}
              onChange={(v) => !clip.locked && commitComp(path, (cd) => ops.setAnimated(cd, clip.id, prop.keys[0], v, lt), `${clip.id}:${prop.keys[0]}`)} />
          ) : prop.keys.map((key) => (
            <Scrub key={key} value={valueAt(clip, key, lt)} units={units(key, frame, prop)} disabled={clip.locked || exprOn} expr={exprOn} onChange={(v, mode) => setValue(key, v, mode)} />
          ))}
        </span>
        <span className="ae-kfnav">
          {animated && (
            <>
              <button type="button" disabled={prev == null} onClick={() => ctx.seekComp(clip.start + prev)} title="Previous keyframe"><ChevronLeft className="w-3 h-3" /></button>
              <button type="button" aria-pressed={onKey} disabled={clip.locked} onClick={() => commitComp(path, (cd) => toggleKeyAt(cd, clip.id, prop.keys, lt))} title={onKey ? 'Remove the keyframe here' : 'Add a keyframe here'}>
                <Diamond className="w-3 h-3" />
              </button>
              <button type="button" disabled={next == null} onClick={() => ctx.seekComp(clip.start + next)} title="Next keyframe"><ChevronRight className="w-3 h-3" /></button>
            </>
          )}
        </span>
      </div>
      <div className="ae-lane">
        <span className="ae-span" style={{ left: xOf(clip.start), width: Math.max(1, clip.duration * ctx.pps) }} />
        {times.map((t) => {
          const frames = clip.keyframes[prop.keys.find((k) => clip.keyframes?.[k]?.some((f) => near(f.t, t)))];
          const i = frames.findIndex((f) => near(f.t, t));
          const sel = keySel.some((k) => k.id === clip.id && k.prop === prop.id && near(k.t, t));
          return (
            <span
              key={t.toFixed(5)}
              className="ae-key"
              data-kf-id={clip.id}
              data-kf-prop={prop.id}
              data-kf-t={t}
              style={{ left: xOf(clip.start + t) }}
              onPointerDown={(e) => ctx.onKeyDownDiamond(e, clip, prop, t)}
              onContextMenu={(e) => ctx.keyMenu(e, clip, prop, t)}
              onDoubleClick={() => ctx.seekComp(clip.start + t)}
              title={`${formatTime(clip.start + t, ctx.fps)} · double-click to go there`}
            >
              <KeyframeIcon inKind={sideKind(frames, i, 'in')} outKind={sideKind(frames, i, 'out')} selected={sel} size={11} />
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** A value you drag left / right to change (Shift: faster, Ctrl: finer), or click to type. */
export function Scrub({ value, units: u, onChange, disabled, expr }) {
  const [editing, setEditing] = useState(false);
  const shown = u.to(value);
  const text = `${Math.round(shown * 10) / 10}${u.suffix || ''}`;
  if (editing) {
    const done = (el, ok) => {
      setEditing(false);
      const n = parseFloat(el.value);
      if (ok && Number.isFinite(n)) onChange(u.from(n), 'commit');
    };
    return (
      <input
        autoFocus
        className="ae-num-input"
        defaultValue={Math.round(shown * 100) / 100}
        onFocus={(e) => e.target.select()}
        onBlur={(e) => done(e.target, true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') done(e.currentTarget, false);
        }}
      />
    );
  }
  return (
    <span
      className={`ae-num ${expr ? 'expr' : disabled ? 'disabled' : ''}`}
      title={expr ? 'Set by an expression' : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0 || disabled) return;
        e.preventDefault();
        const x0 = e.clientX;
        let moved = false;
        const move = (ev) => {
          const dx = ev.clientX - x0;
          if (!moved && Math.abs(dx) < 3) return;
          const k = ev.shiftKey ? 10 : ev.ctrlKey || ev.metaKey ? 0.1 : 1;
          onChange(u.from(shown + dx * u.step * k), moved ? 'live' : 'start');
          moved = true;
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          if (!moved) setEditing(true);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    >
      {text}
    </span>
  );
}

/** The expression of one property, edited in place under it (as in After Effects). */
function ExprRow({ clip, prop, ctx }) {
  const { path, outlineW, comp } = ctx;
  const expr = clip.expr?.[prop.id] || { code: '' };
  const [draft, setDraft] = useState(expr.code);
  const ta = useRef(null);
  useEffect(() => setDraft(expr.code), [expr.code]);
  const save = (code) => code !== expr.code && commitComp(path, (cd) => setExpression(cd, clip.id, prop.id, { code }));
  const syntax = checkExpression(draft);
  // the run-time error shows once the expression has been evaluated with the saved code
  const err = syntax || (draft === expr.code && expr.on !== false ? exprError(clip.id, prop.id) : null);
  const lines = Math.max(1, Math.min(8, draft.split('\n').length));

  // drag the pick whip onto another property to reference it
  const whip = (e) => {
    e.preventDefault();
    const up = (ev) => {
      window.removeEventListener('pointerup', up);
      const row = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-prop-ref]');
      if (!row) return;
      const target = comp.clips.find((c) => c.id === row.dataset.propRef);
      const tp = target && propsFor(target, null).find((p) => p.id === row.dataset.propId);
      const ref = tp && exprRef(target, tp, target.id === clip.id);
      if (!ref) return S().notify('That property can\'t be referenced from an expression yet');
      const el = ta.current;
      const a = el?.selectionStart ?? draft.length, b = el?.selectionEnd ?? draft.length;
      const next = draft === 'value' ? ref : draft.slice(0, a) + ref + draft.slice(b);
      setDraft(next);
      save(next);
    };
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="ae-row expr" style={{ height: lines * 15 + 10 }}>
      <div className="ae-cell prop" style={{ width: outlineW, alignItems: 'flex-start', paddingTop: 4 }}>
        <span className="ae-prop-indent" />
        <button type="button" className="ae-stopwatch" aria-pressed={expr.on !== false} onClick={() => commitComp(path, (cd) => setExpression(cd, clip.id, prop.id, { on: expr.on === false }))} title={expr.on === false ? 'Turn the expression on' : 'Turn the expression off'}>
          <Equal className="w-3 h-3" />
        </button>
        <button type="button" className="ae-whip-btn" onPointerDown={whip} title="Pick whip: drag onto a property to use its value"><Link2 className="w-3 h-3" /></button>
        <button type="button" className="ae-pick" onClick={(e) => openMenu(e, EXPRESSION_PRESETS.map(([label, code]) => ({ label, onClick: () => (setDraft(code), save(code)) })))} title="Expression presets">Presets</button>
        <span className="ae-expr-status" data-err={err ? true : undefined} title={err ? `Line ${err.line}: ${err.message}` : 'Expression OK'}>
          {err ? <><CircleAlert className="w-3 h-3 shrink-0" /><span className="truncate">Line {err.line}: {err.message}</span></> : 'Expression'}
        </span>
      </div>
      <div className="ae-lane">
        <textarea
          ref={ta}
          className="ae-expr"
          spellCheck={false}
          value={draft}
          rows={lines}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => save(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || e.code === 'NumpadEnter')) {
              e.preventDefault();
              save(draft);
            } else if (e.key === 'Escape') {
              setDraft(expr.code);
              e.currentTarget.blur();
            }
          }}
          aria-label={`Expression for ${prop.label}`}
        />
      </div>
    </div>
  );
}

/** A mask's mode, inverted switch and "edit in the viewer" toggle, on its Path row. */
function MaskControls({ clip, mask, ctx }) {
  const active = useStudio((s) => s.activeMask?.clipId === clip.id && s.activeMask?.maskId === mask.id);
  const set = (changes) => commitComp(ctx.path, (cd) => setMaskField(cd, clip.id, mask.id, changes));
  return (
    <>
      <button type="button" className="ae-pick" onClick={(e) => openMenu(e, MASK_MODES.map(([v, l]) => ({ label: `${mask.mode === v ? '✓  ' : '    '}${l}`, onClick: () => set({ mode: v }) })))} title="Mask mode">
        {MASK_MODES.find(([v]) => v === mask.mode)?.[1] || 'Add'}
      </button>
      <label className="ae-check" title="Inverted: keep what is outside the mask">
        <input type="checkbox" checked={!!mask.inverted} onChange={(e) => set({ inverted: e.target.checked })} />Inverted
      </label>
      <button type="button" className="ae-pick" aria-pressed={active} disabled={!ctx.comp.root} onClick={() => {
        // the viewer shows a mask's points only for the selected layer
        if (!active) S().select([clip.id]);
        S().setActiveMask(active ? null : { clipId: clip.id, maskId: mask.id });
      }} title={ctx.comp.root ? 'Drag the mask points in the viewer' : 'Masks inside a pre-comp are edited with their values here'}>
        {active ? 'Editing' : 'Edit'}
      </button>
    </>
  );
}
