'use client';

/*
 * Video / image clip inspector, CapCut style:
 *   Basic  Transform (align, scale, position, rotate + quick rotate / flip), Opacity & blend,
 *          Fit & crop, In and out (fade, transitions), then Add for Rounded corners, Glass, Cloner,
 *          Canvas background and Pan & zoom (shown once in use)
 *   Speed  Normal (big readout, log slider with marks, reverse, freeze) | Curve (presets + an After
 *          Effects style speed graph: Bezier segments, auto / ease / linear / hold points, draggable
 *          handles), plus a Smooth motion card (frame interpolation, one-click smooth slow-mo)
 */
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown, ArrowLeft, ArrowLeftRight, ArrowRight, ArrowUp, ArrowUpDown, Crop, Expand, Film, FlipHorizontal2, FlipVertical2, Gauge, Image as ImageIcon, Layers, Maximize,
  Minimize, Palette, Plus, RotateCcw, RotateCw, Snowflake, Spline, StretchHorizontal, Trash2, Wand2, ZoomIn, ZoomOut,
} from 'lucide-react';
import { useOpenStudio as useStudio, useShownTime } from '../../store';
import {
  CORNERS, CURVE_KINDS, CURVE_PRESETS, DEFAULT_TRANSFORM, GLASS_DEFAULTS, MAX_RAMP_SPEED, MIN_RAMP_SPEED, canGlass, canRound, clipEnd, curveHandles, curveSegment, formatTime,
  frameSize, hasGlass, isCurveV2, rampAt, rampPoints, rateAt, setCorners, sourceLength, startRadius, toCurveV2, valueAt,
} from '../../model';
import { getRetimer } from '../../engine/retime';
import * as ops from '../../ops';
import { edit, mediaResolver, playback } from '../../actions';
import { BLEND_MODES, OVERLAYS, TRANSITIONS, TRANSITION_DEFAULTS, TRANSITION_EASES, transitionColor, transitionWindow } from '../../engine/catalog';
import { fillPlaceholder } from '../../templates';
import { setFade } from '../Timeline';
import { Dropdown, InfoTip, NumberBox, transitionOptions } from '../ui';
import { useT } from '../../i18n';
import { upd, useLocal } from './common';
import { perfProfile } from '../../engine/perf';
import { AnchorGrid, toggleAnchorTool } from '../../advanced/AnchorAligner';
import { anchorToSpot, hasAnchor } from '../../advanced/anchor';
import { AddableCards, Card, CardAction, IconToggle, KRow, ResetIcon, Row, ScaleRows, Segmented, SubLabel, Swatches, Switch, TileGrid } from './controls';
import { ClonerCard } from './ClonerCard';
import { OpacityBlend } from './TextInspector';
import { canClone, hasCloner, newCloner } from '@framity/shared/studio/cloner';
import { findClip, localTime } from '../../scope';
import { compFrame } from '@framity/shared/studio/comps';
import { AlignButtons, useAlign } from '../AlignTools';
import { MotionPresetsButton } from './MotionPresets';
import { pairKeys, pathKeys, smoothPath, straightPath } from '@framity/shared/studio/motionPath';

const S = () => useStudio.getState();
const VISUAL_MEDIA = ['video', 'image', 'gif', 'compound', 'placeholder', 'lottie', 'color', 'overlay'];

const KB_PRESETS = {
  zoomIn: { from: { scale: 1, x: 0, y: 0 }, to: { scale: 1.25, x: 0, y: 0 } },
  zoomOut: { from: { scale: 1.25, x: 0, y: 0 }, to: { scale: 1, x: 0, y: 0 } },
  panLeft: { from: { scale: 1.2, x: 0.06, y: 0 }, to: { scale: 1.2, x: -0.06, y: 0 } },
  panRight: { from: { scale: 1.2, x: -0.06, y: 0 }, to: { scale: 1.2, x: 0.06, y: 0 } },
  panUp: { from: { scale: 1.2, x: 0, y: 0.05 }, to: { scale: 1.2, x: 0, y: -0.05 } },
  panDown: { from: { scale: 1.2, x: 0, y: -0.05 }, to: { scale: 1.2, x: 0, y: 0.05 } },
};
const KB_TILES = [
  { id: 'zoomIn', label: 'Zoom in', icon: ZoomIn }, { id: 'zoomOut', label: 'Zoom out', icon: ZoomOut },
  { id: 'panLeft', label: 'Pan left', icon: ArrowLeft }, { id: 'panRight', label: 'Pan right', icon: ArrowRight },
  { id: 'panUp', label: 'Pan up', icon: ArrowUp }, { id: 'panDown', label: 'Pan down', icon: ArrowDown },
];

/** Thumbnail tile showing how strong a background blur is. */
function BlurArt({ amount, thumb }) {
  return (
    <span className="w-9 h-9 rounded-lg overflow-hidden relative" style={{ background: '#333' }}>
      {thumb && <img src={thumb} alt="" className="absolute inset-0 w-full h-full object-cover" style={{ filter: `blur(${amount / 12}px)`, transform: 'scale(1.2)' }} />}
    </span>
  );
}

const CORNER_NAMES = { tl: 'Top left', tr: 'Top right', br: 'Bottom right', bl: 'Bottom left' };

/** Rounded corners: one radius for all four, or one each. */
function CornersCard({ clip, local, onToggle }) {
  const values = CORNERS.map((k) => valueAt(clip, `corner.${k}`, local));
  const same = values.every((v) => Math.abs(v - values[0]) < 0.01);
  const [each, setEach] = useState(false);
  const apart = each || !same;
  // all four together, each with its own keyframe where it has any
  const setAll = (v) => S().commit((d) => CORNERS.forEach((k) => ops.setAnimated(d, clip.id, `corner.${k}`, Math.max(0, v), local)), `${clip.id}:corners`, { clips: [clip.id] });
  return (
    <Card title="Rounded corners" enabled={!!clip.corners} onToggle={onToggle}>
      {clip.corners && (
        <>
          {apart
            ? CORNERS.map((k) => <KRow key={k} clip={clip} k={`corner.${k}`} label={CORNER_NAMES[k]} min={0} max={300} suffix="px" local={local} />)
            : <Row label="Radius" value={Math.round(values[0] * 10) / 10} min={0} max={300} suffix="px" onChange={setAll} />}
          <button type="button" className="st-btn w-full" aria-pressed={apart} onClick={() => {
            if (apart && !same) setAll(values[0]);
            setEach(!apart);
          }}>
            {apart ? 'Same radius for all corners' : 'Set each corner (and keyframe it)'}
          </button>
        </>
      )}
    </Card>
  );
}

/** Frosted glass: blurs what is behind the layer. */
function GlassCard({ clip, local, onToggle }) {
  return (
    <Card
      title="Glass"
      info="Blurs what is behind this layer, like frosted glass. Make the layer's fill partly see-through to see it."
      enabled={hasGlass(clip)}
      onToggle={onToggle}
    >
      <KRow clip={clip} k="glass.blur" label="Blur" min={0} max={100} suffix="px" local={local} />
      <KRow clip={clip} k="glass.saturation" label="Saturation" min={-100} max={100} local={local} />
      <KRow clip={clip} k="glass.brightness" label="Brightness" min={-100} max={100} local={local} />
    </Card>
  );
}

/** The line a layer's position keyframes make: curved or straight, and whether the layer faces along it. */
function PathCard({ clip }) {
  const shown = useStudio((s) => s.prefs.motionPaths !== false);
  const { width, height } = frameSize(useStudio((s) => s.doc.settings));
  const keys = pathKeys(clip);
  const curved = keys.some((q) => q.x.so || q.x.si || q.y.so || q.y.si);
  const count = Math.max(clip.keyframes?.x?.length || 0, clip.keyframes?.y?.length || 0);
  if (count < 2 && clip.orient !== true) return null;
  return (
    <Card title="Motion path" summary={curved ? 'Curved' : 'Straight'}
      info="The line this layer moves along. On the preview: drag the squares (keyframes) and the round handles, double-click a square for curve / corner. The dots are frames: close together is slow.">
      <div className="flex gap-1.5">
        <button type="button" className="st-btn sm flex-1" disabled={count < 3} title={count < 3 ? 'Needs three position keyframes. With two, double-click a square on the preview and pull its handle' : 'One flowing line through all the keyframes'}
          onClick={() => upd(clip, (c) => { pairKeys(c, (k, t) => valueAt(c, k, t)); smoothPath(c, width / height); })}><Spline className="w-3.5 h-3.5" />Smooth</button>
        <button type="button" className="st-btn sm flex-1" disabled={!curved} onClick={() => upd(clip, (c) => straightPath(c))}>Straight</button>
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[12px]" style={{ color: 'var(--s-dim)' }} title="Turns the layer to face the way it moves. Its own rotation is added: use it when the artwork doesn't point right">Face along the path</span>
        <Switch checked={clip.orient === true} onChange={(on) => upd(clip, (c) => { if (on) c.orient = true; else delete c.orient; })} label="Face along the path" />
      </div>
      <div className="flex items-center justify-between">
        <span className="text-[12px]" style={{ color: 'var(--s-dim)' }}>Show on the preview</span>
        <Switch checked={shown} onChange={(on) => S().setPref('motionPaths', on)} label="Show motion paths on the preview" />
      </div>
    </Card>
  );
}

/** Line the selected clips up with the frame, the safe area or each other. */
function AlignRow() {
  const { count } = useAlign();
  if (!count) return null;
  return <div className="st-align-row" role="toolbar" aria-label="Align"><AlignButtons /></div>;
}

export function VideoBasicTab({ clip, local }) {
  const media = useStudio((s) => s.doc.media);
  const cropMode = useStudio((s) => s.cropMode);
  const thumb = media.find((m) => m.id === clip.mediaId)?.thumb;
  const isMedia = VISUAL_MEDIA.includes(clip.kind);
  const kbKey = Object.entries(KB_PRESETS).find(([, v]) => JSON.stringify(v) === JSON.stringify(clip.kenBurns))?.[0] || (clip.kenBurns ? 'custom' : null);
  // a sized pre-comp's box is where the comp sits, not a split-screen cell
  const fullBox = !clip.box || (clip.box.x === 0 && clip.box.y === 0 && clip.box.w === 1 && clip.box.h === 1) || (clip.kind === 'compound' && !!compFrame(clip.nested));
  const bg = clip.bgFill || { type: 'none' };
  const rotation = valueAt(clip, 'rotation', local);
  const rotateBy = (d) => edit.setProp(clip, 'rotation', Math.round((rotation + d) * 10) / 10);
  const turnCorners = (on) => upd(clip, (c) => setCorners(c, on ? startRadius(c) : null));
  const turnGlass = (on) => upd(clip, (c) => (c.glass = { ...GLASS_DEFAULTS, ...c.glass, on }));
  const turnCloner = (on) => upd(clip, (c) => (c.cloner = c.cloner ? { ...c.cloner, on } : newCloner('grid')));
  const turnBg = (on) => upd(clip, (c) => (c.bgFill = { ...c.bgFill, type: on ? 'blur' : 'none', blur: c.bgFill?.blur ?? 30 }));
  const turnPan = (on) => upd(clip, (c) => (c.kenBurns = on ? structuredClone(KB_PRESETS.zoomIn) : null));
  const cropped = ['l', 'r', 't', 'b'].some((e) => clip.crop?.[e] > 0) || Object.keys(clip.keyframes || {}).some((k) => k.startsWith('crop.'));

  return (
    <div className="st-cards">
      {clip.kind === 'placeholder' && (
        <Card title="Placeholder" info="Drop a clip or photo on it in the timeline, or pick one here." defaultOpen>
          <Dropdown
            className="!h-9"
            value=""
            placeholder="Choose media…"
            ariaLabel="Fill the placeholder"
            options={media.filter((m) => ['video', 'image', 'gif'].includes(m.type)).map((m) => [m.id, m.name])}
            onChange={(id) => {
              const m = media.find((x) => x.id === id);
              if (m) S().commit((d) => fillPlaceholder(d, clip.id, m));
            }}
          />
        </Card>
      )}
      {clip.kind === 'overlay' && (
        <Card title="Overlay" defaultOpen>
          <Dropdown className="!h-9" value={clip.overlay} onChange={(v) => upd(clip, (c) => (c.overlay = v))} options={OVERLAYS.map((o) => [o.id, o.name])} ariaLabel="Overlay" />
        </Card>
      )}
      {clip.kind === 'color' && (
        <Card title="Colour" defaultOpen>
          <Swatches gradient value={clip.fill || '#222222'} onChange={(v) => upd(clip, (c) => (c.fill = v), 'fill')} />
        </Card>
      )}

      <Card
        title="Transform"
        defaultOpen
        actions={<>{!['null', 'camera', 'light', 'model'].includes(clip.kind) && <MotionPresetsButton clip={clip} />}<CardAction title="Reset position, scale, rotation and anchor point" onClick={() => upd(clip, (c) => {
          c.transform = { ...DEFAULT_TRANSFORM, opacity: c.transform.opacity };
          for (const k of ['x', 'y', 'scale', 'scaleY', 'rotation', 'ax', 'ay']) delete c.keyframes[k];
        })}><ResetIcon className="w-3.5 h-3.5" /></CardAction></>}
      >
        <AlignRow />
        <ScaleRows clip={clip} local={local} />
        <KRow clip={clip} k="x" label="Position X" min={-100} max={100} step={0.1} scale={100} local={local} />
        <KRow clip={clip} k="y" label="Position Y" min={-100} max={100} step={0.1} scale={100} local={local} />
        <KRow clip={clip} k="rotation" label="Rotation" min={-360} max={360} step={0.5} suffix="°" local={local} />
        <div className="flex gap-1 p-0.5 rounded-lg mt-0.5" style={{ background: 'var(--s-bg)' }}>
          <IconToggle title="Rotate 90° left" onClick={() => rotateBy(-90)}><RotateCcw className="w-4 h-4" /></IconToggle>
          <IconToggle title="Rotate 90° right" onClick={() => rotateBy(90)}><RotateCw className="w-4 h-4" /></IconToggle>
          <span className="w-px my-1.5" style={{ background: 'var(--s-line)' }} />
          <IconToggle title="Flip horizontal" on={clip.transform.flipH} onClick={() => upd(clip, (c) => (c.transform.flipH = !c.transform.flipH))}><FlipHorizontal2 className="w-4 h-4" /></IconToggle>
          <IconToggle title="Flip vertical" on={clip.transform.flipV} onClick={() => upd(clip, (c) => (c.transform.flipV = !c.transform.flipV))}><FlipVertical2 className="w-4 h-4" /></IconToggle>
        </div>
        {hasAnchor(clip) && (
          <div className="st-row mt-1">
            <span className="st-name" title="The spot the clip turns and scales from">Anchor point</span>
            <AnchorGrid className="small" />
            <div className="flex flex-col gap-1 items-start">
              <button type="button" className="st-btn sm" title="Drag the anchor on the preview, or type it in pixels (Ctrl+Alt+A)" onClick={toggleAnchorTool}>Move on preview</button>
              <button type="button" className="st-btn ghost sm" title="Put the anchor in the middle of what you see" onClick={() => anchorToSpot(0.5, 0.5)}>Centre</button>
            </div>
          </div>
        )}
      </Card>

      <PathCard clip={clip} />

      {clip.kind === 'text' ? <OpacityBlend clip={clip} /> : <Card title="Opacity & blend" defaultOpen>
        <KRow clip={clip} k="opacity" label="Opacity" min={0} max={100} scale={100} suffix="%" local={local} />
        <div className="st-row">
          <span className="st-name">Blend</span>
          <Dropdown className="flex-1" value={clip.blend || 'normal'} onChange={(v) => upd(clip, (c) => (c.blend = v))} options={BLEND_MODES} ariaLabel="Blend mode" searchable={false} />
        </div>
      </Card>}

      {isMedia && !['compound', 'placeholder', 'color', 'overlay'].includes(clip.kind) && (
        <Card title="Fit & crop" defaultOpen={cropped}>
          <Segmented value={clip.fit} onChange={(v) => upd(clip, (c) => (c.fit = v))} options={[['contain', 'Fit', Minimize], ['cover', 'Fill', Maximize], ['width', 'Width', ArrowLeftRight], ['height', 'Height', ArrowUpDown], ['fill', 'Stretch', StretchHorizontal]]} iconOnly />
          <button type="button" className="st-btn w-full" aria-pressed={cropMode} onClick={() => S().setCropMode(!cropMode)}>
            <Crop className="w-3.5 h-3.5" />{cropMode ? 'Done cropping' : 'Crop on the preview'}
          </button>
          <KRow clip={clip} k="crop.l" label="Left" min={0} max={90} scale={100} suffix="%" local={local} />
          <KRow clip={clip} k="crop.r" label="Right" min={0} max={90} scale={100} suffix="%" local={local} />
          <KRow clip={clip} k="crop.t" label="Top" min={0} max={90} scale={100} suffix="%" local={local} />
          <KRow clip={clip} k="crop.b" label="Bottom" min={0} max={90} scale={100} suffix="%" local={local} />
        </Card>
      )}

      {isMedia && !fullBox && (
        <Card title="Split-screen cell" defaultOpen>
          <p className="text-[11px]" style={{ color: 'var(--s-dim)' }}>Placed in a cell of {Math.round(clip.box.w * 100)}% × {Math.round(clip.box.h * 100)}% of the frame.</p>
          <button type="button" className="st-btn" onClick={() => upd(clip, (c) => (c.box = { x: 0, y: 0, w: 1, h: 1 }))}>Use the full frame</button>
        </Card>
      )}

      <InOutCard clip={clip} />

      <AddableCards key={clip.id} label="Add" title="Rounded corners, glass, cloner, canvas background, pan & zoom" items={[
        canRound(clip) && { id: 'corners', label: 'Rounded corners', used: !!clip.corners, add: () => turnCorners(true), card: <CornersCard clip={clip} local={local} onToggle={turnCorners} /> },
        canGlass(clip) && { id: 'glass', label: 'Glass', used: hasGlass(clip), add: () => turnGlass(true), card: <GlassCard clip={clip} local={local} onToggle={turnGlass} /> },
        canClone(clip) && { id: 'cloner', label: 'Cloner', used: hasCloner(clip), add: () => turnCloner(true), card: <ClonerCard clip={clip} local={local} onToggle={turnCloner} /> },
        isMedia && clip.kind !== 'overlay' && { id: 'bg', label: 'Canvas background', used: bg.type !== 'none', add: () => turnBg(true), card: (
          <Card title="Canvas background" info="Fills the empty space around the clip, e.g. a vertical video in a 16:9 frame." enabled={bg.type !== 'none'} onToggle={turnBg}>
            <Segmented value={bg.type} onChange={(v) => upd(clip, (c) => (c.bgFill = { ...c.bgFill, type: v }))} options={[['blur', 'Blur', Expand], ['color', 'Colour', Palette], ['image', 'Image', ImageIcon]]} />
            {bg.type === 'blur' && (
              <TileGrid
                cols={4}
                value={[12, 30, 55, 80].reduce((best, b) => (Math.abs(b - (bg.blur ?? 30)) < Math.abs(best - (bg.blur ?? 30)) ? b : best), 30)}
                onChange={(v) => upd(clip, (c) => (c.bgFill.blur = v))}
                items={[[12, 'Light'], [30, 'Medium'], [55, 'Strong'], [80, 'Max']].map(([v, label]) => ({ id: v, label, art: <BlurArt amount={v} thumb={thumb} /> }))}
              />
            )}
            {bg.type === 'color' && <Swatches value={bg.color || '#000000'} onChange={(v) => upd(clip, (c) => (c.bgFill.color = v), 'bgcolor')} />}
            {bg.type === 'image' && (
              <Dropdown
                className="!h-9"
                value={bg.mediaId || ''}
                placeholder="Choose an image from Media…"
                ariaLabel="Background image"
                options={media.filter((m) => m.type === 'image').map((m) => [m.id, m.name])}
                onChange={(v) => upd(clip, (c) => (c.bgFill.mediaId = v || null))}
              />
            )}
          </Card>
        ) },
        isMedia && { id: 'pan', label: 'Pan & zoom', used: !!clip.kenBurns, add: () => turnPan(true), card: (
          <Card title="Pan & zoom" enabled={!!clip.kenBurns} onToggle={turnPan}>
            <TileGrid cols={3} value={kbKey} onChange={(id) => upd(clip, (c) => (c.kenBurns = structuredClone(KB_PRESETS[id])))} items={KB_TILES} />
            {clip.kenBurns && (
              <>
                <Row label="Start zoom" value={Math.round(clip.kenBurns.from.scale * 100)} min={100} max={200} suffix="%" onChange={(v) => upd(clip, (c) => (c.kenBurns.from.scale = v / 100), 'kb.fs')} />
                <Row label="End zoom" value={Math.round(clip.kenBurns.to.scale * 100)} min={100} max={200} suffix="%" onChange={(v) => upd(clip, (c) => (c.kenBurns.to.scale = v / 100), 'kb.ts')} />
              </>
            )}
          </Card>
        ) },
      ].filter(Boolean)} />
    </div>
  );
}

/**
 * Transition at one end of the clip: a cut with the touching clip, or a fade from / to nothing.
 * Type, length, where it sits on the cut, speed curve, strength, direction and colour, plus a
 * button that plays just the transition.
 */
function TransitionEnd({ clip, side }) {
  const doc = useStudio((s) => s.doc);
  const def = useStudio((s) => s.prefs.defaultTransition);
  const { prev, next } = ops.neighbours(doc, clip);
  // the end of a clip that touches the next one is that clip's cut transition
  const owner = side === 'out' && next ? next : clip;
  const tr = side === 'out' && !next ? clip.transitionOut : owner.transitionIn;
  const other = side === 'in' ? prev : next;
  const isCut = !!other;
  const set = (type, duration) => S().commit((d) => ops.setTransition(d, clip.id, side, type, duration ?? tr?.duration ?? def.duration), `${clip.id}:tr${side}`);
  const opt = (changes, mergeKey) => S().commit((d) => ops.setTransitionOptions(d, clip.id, side, changes), mergeKey && `${clip.id}:tr${side}:${mergeKey}`);
  const o = { ...TRANSITION_DEFAULTS, ...(tr || {}) };
  const maxLen = Math.max(0.2, Math.min(5, isCut ? Math.min(clip.duration, other.duration) : clip.duration / 2));
  const defColor = tr && transitionColor(tr.type);
  const meta = tr && TRANSITIONS.find((x) => x.id === tr.type);
  const idx = tr ? TRANSITIONS.findIndex((x) => x.id === tr.type) : -1;
  const step = (d) => set(TRANSITIONS[(idx + d + TRANSITIONS.length) % TRANSITIONS.length].id);
  // play from a moment before the transition to a moment after it
  const playIt = () => {
    const cutAt = side === 'in' ? clip.start : clipEnd(clip);
    const from = isCut ? transitionWindow(cutAt, tr).from : side === 'in' ? clip.start : clipEnd(clip) - tr.duration;
    playback.pause();
    playback.seek(Math.max(0, from - 0.6));
    setTimeout(playback.play, 30);
  };
  return (
    <Card
      sub
      title={side === 'in' ? 'Transition in' : 'Transition out'}
      info={`${other ? `Blends with the ${side === 'in' ? 'clip before' : 'next clip'}.` : side === 'in' ? 'Starts from black / nothing.' : 'Ends to black / nothing.'}${meta?.cat === 'seamless' ? ' Seamless: the move carries through the cut, edges are filled with mirrored picture. Best at 0.4–0.8 s.' : ''}`}
      enabled={!!tr}
      onToggle={(on) => set(on ? def.type : null, def.duration)}
    >
      {tr && (
        <>
          <div className="flex items-center gap-1">
            <button type="button" className="st-btn ghost icon" title="Previous transition" aria-label="Previous transition" onClick={() => step(-1)}><ArrowLeft className="w-3.5 h-3.5" /></button>
            <Dropdown className="!h-9 flex-1 min-w-0" value={tr.type} onChange={set} options={transitionOptions()} ariaLabel="Transition" />
            <button type="button" className="st-btn ghost icon" title="Next transition" aria-label="Next transition" onClick={() => step(1)}><ArrowRight className="w-3.5 h-3.5" /></button>
          </div>
          <Row label="Duration" value={tr.duration} min={0.1} max={maxLen} step={0.05} suffix="s" onChange={(v) => set(tr.type, v)} />
          {isCut && (
            <>
              <SubLabel>Alignment</SubLabel>
              <Segmented value={o.at === 0 ? 0 : o.at === 1 ? 1 : o.at === 0.5 ? 0.5 : null} onChange={(v) => opt({ at: v })} options={[[0, 'Start at cut'], [0.5, 'Centre'], [1, 'End at cut']]} />
            </>
          )}
          <SubLabel>Speed curve</SubLabel>
          <Dropdown className="!h-8" value={o.ease} onChange={(v) => opt({ ease: v })} options={TRANSITION_EASES} ariaLabel="Speed curve" />
          <Row label="Intensity" value={Math.round(o.intensity * 100)} min={20} max={200} step={5} suffix="%" onChange={(v) => opt({ intensity: v / 100 }, 'intensity')} />
          <SubLabel>Direction</SubLabel>
          <Segmented value={o.direction} onChange={(v) => opt({ direction: v })} options={[['normal', 'Normal', ArrowRight], ['reverse', 'Reverse', ArrowLeft], ['flip', 'Flip', ArrowUp]]} />
          {defColor && (
            <>
              <SubLabel>Colour</SubLabel>
              <div className="flex items-center gap-2">
                <input type="color" className="w-9 h-8 rounded-md cursor-pointer bg-transparent" value={o.color || defColor} onChange={(e) => opt({ color: e.target.value }, 'color')} aria-label="Transition colour" />
                {['#000000', '#ffffff', '#ff6b35', '#ffd60a', '#ff2d55', '#5ac8fa'].map((c) => (
                  <button key={c} type="button" className="w-6 h-6 rounded-full" style={{ background: c, boxShadow: (o.color || defColor).toLowerCase() === c ? '0 0 0 2px var(--s-accent)' : 'inset 0 0 0 1px var(--s-line)' }} title={c} aria-label={`Colour ${c}`} onClick={() => opt({ color: c })} />
                ))}
              </div>
            </>
          )}
          <div className="flex gap-1.5 pt-1">
            <button type="button" className="st-btn sm flex-1" onClick={playIt} title="Play this transition"><Film className="w-3.5 h-3.5" />Play transition</button>
            <button type="button" className="st-btn sm ghost" title="Reset the options (keeps the type and length)" onClick={() => opt({ ease: 'auto', intensity: 1, direction: 'normal', at: 0.5, color: null })}><RotateCcw className="w-3.5 h-3.5" />Reset</button>
          </div>
        </>
      )}
    </Card>
  );
}

/** How the clip starts and ends: fades, and a transition at each end. */
function InOutCard({ clip }) {
  const t = useT();
  const doc = useStudio((s) => s.doc);
  const cuts = !['audio', 'adjustment'].includes(clip.kind);
  const { next } = ops.neighbours(doc, clip);
  const trIn = cuts && clip.transitionIn, trOut = cuts && (next ? next.transitionIn : clip.transitionOut);
  const name = (tr) => TRANSITIONS.find((x) => x.id === tr.type)?.name || tr.type;
  const used = [(clip.fade?.in > 0 || clip.fade?.out > 0) && t('Fade'), trIn && `${t('In')}: ${name(trIn)}`, trOut && `${t('Out')}: ${name(trOut)}`].filter(Boolean);
  return (
    <Card title={t('In and out')} active={used.length > 0} summary={used.join(' · ')}>
      <FadeCard clip={clip} />
      {cuts && <TransitionEnd clip={clip} side="in" />}
      {cuts && <TransitionEnd clip={clip} side="out" />}
    </Card>
  );
}

function FadeCard({ clip }) {
  const get = (side) => (clip.kind === 'audio' ? clip.audio?.[side === 'in' ? 'fadeIn' : 'fadeOut'] : clip.fade?.[side]) || 0;
  const set = (side, v) => upd(clip, (c) => setFade(c, side, v), `fade.${side}`);
  const max = Math.max(0.1, Math.min(10, clip.duration / 2));
  return (
    <Card sub title="Fade" info="Or drag the white handles at the clip’s top corners on the timeline." enabled={get('in') > 0 || get('out') > 0} onToggle={(on) => upd(clip, (c) => (setFade(c, 'in', on ? Math.min(0.5, max) : 0), setFade(c, 'out', on ? Math.min(0.5, max) : 0)))}>
      <Row label="Fade in" value={get('in')} min={0} max={max} step={0.05} suffix="s" onChange={(v) => set('in', v)} />
      <Row label="Fade out" value={get('out')} min={0} max={max} step={0.05} suffix="s" onChange={(v) => set('out', v)} />
    </Card>
  );
}


// ---- speed ---------------------------------------------------------------------------------

const G_MIN = Math.log10(MIN_RAMP_SPEED), G_MAX = Math.log10(MAX_RAMP_SPEED);
const GRID_SPEEDS = [0.1, 0.25, 0.5, 1, 2, 4, 10];
const clampSpeed = (v) => Math.max(MIN_RAMP_SPEED, Math.min(MAX_RAMP_SPEED, v));
const fmtX = (v) => `${v >= 10 ? Math.round(v) : Math.round(v * 100) / 100}x`;
const lg = (s) => Math.log10(clampSpeed(s));
const r3 = (v) => Math.round(v * 1000) / 1000;
const FLAT = [{ u: 0, s: 1, k: 'auto' }, { u: 1, s: 1, k: 'auto' }];
const MAX_SLOPE = 40;

/** Small read-only curve (preset tiles). */
export function RampGraph({ points, height = 24 }) {
  const W = 100;
  const toY = (s) => height - ((lg(s) - G_MIN) / (G_MAX - G_MIN)) * height;
  const d = Array.from({ length: 41 }, (_, i) => i / 40).map((u, i) => `${i ? 'L' : 'M'}${u * W},${toY(rampAt(points, u))}`).join(' ');
  return (
    <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" className="w-full rounded-md" style={{ background: 'var(--s-bg)', height }}>
      <line x1="0" x2={W} y1={toY(1)} y2={toY(1)} stroke="var(--s-faint)" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />
      <path d={d} fill="none" stroke="#ff7a7f" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Point marker, shaped by its interpolation like After Effects keyframes. */
function KeyShape({ x, y, k, on }) {
  const fill = on ? '#fff' : 'var(--s-bg)';
  const stroke = on ? '#ff6f96' : '#ffb3c6';
  const r = on ? 5.5 : 4.5;
  if (k === 'hold') return <rect x={x - r + 0.5} y={y - r + 0.5} width={2 * r - 1} height={2 * r - 1} rx="1.5" fill={fill} stroke={stroke} strokeWidth="2" />;
  if (k === 'linear') return <path d={`M${x},${y - r - 1} L${x + r + 1},${y} L${x},${y + r + 1} L${x - r - 1},${y} Z`} fill={fill} stroke={stroke} strokeWidth="2" strokeLinejoin="round" />;
  return <circle cx={x} cy={y} r={r} fill={fill} stroke={stroke} strokeWidth="2" />;
}

/**
 * Speed graph editor, After Effects style. Shows the effective speed (curve x clip speed) over
 * the clip on a log scale; segments are the real Bezier curves that play.
 *   click the line: add a point there and drag it     double-click: add a point / remove one
 *   drag a point: speed + timing (snaps to 1x and the playhead; Shift: speed only; Ctrl: no snap)
 *   drag the selected point's handles: shape the ramp (Alt: break the tangent)
 *   arrows nudge, Delete removes, Esc deselects; drag the ruler to scrub
 */
function SpeedCurveEditor({ clip, points, raw, onChange, selected, setSelected }) {
  const wrap = useRef(null);
  const svgRef = useRef(null);
  const dragging = useRef(false);
  const addedAt = useRef(0);
  const [width, setWidth] = useState(280);
  const [hover, setHover] = useState(null);
  const [tip, setTip] = useState(null);
  const local = useShownTime((t) => Math.max(0, Math.min(clip.duration, localTime(clip, t))));
  const ids = useId().replace(/:/g, '');
  const H = 196, PL = 34, PR = 12, PT = 12, PB = 22;
  const gw = Math.max(40, width - PL - PR), gh = H - PT - PB;
  const mul = clip.speed || 1;
  const off = Math.log10(mul);
  const dur = clip.duration;
  const n = points.length;

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // log10 of the effective speed <-> pixels
  const xOf = (u) => PL + u * gw;
  const uOf = (x) => Math.max(0, Math.min(1, (x - PL) / gw));
  const Y = (L) => PT + gh - ((L - G_MIN) / (G_MAX - G_MIN)) * gh;
  const Linv = (y) => G_MIN + (1 - (y - PT) / gh) * (G_MAX - G_MIN);
  const yOfS = (s) => Y(Math.max(G_MIN, Math.min(G_MAX, lg(s) + off)));
  const sOfY = (y) => clampSpeed(Math.pow(10, Linv(y))) / mul;
  // the speed actually played (old curves keep their own maths until edited)
  const curS = (u) => rampAt(raw || points, u);

  const handles = curveHandles(points);
  let curveD;
  if (raw) {
    curveD = Array.from({ length: 161 }, (_, i) => i / 160).map((u, i) => `${i ? 'L' : 'M'}${xOf(u).toFixed(1)},${yOfS(curS(u)).toFixed(1)}`).join(' ');
  } else {
    const py = (L) => Y(L + off).toFixed(1);
    curveD = `M${xOf(points[0].u).toFixed(1)},${py(lg(points[0].s))}`;
    for (let i = 0; i < n - 1; i++) {
      const [, y0, x1, y1, x2, y2, x3, y3] = curveSegment(points, handles, i);
      if (points[i].k === 'hold') curveD += ` L${xOf(x3).toFixed(1)},${py(y0)} L${xOf(x3).toFixed(1)},${py(y3)}`;
      else curveD += ` C${xOf(x1).toFixed(1)},${py(y1)} ${xOf(x2).toFixed(1)},${py(y2)} ${xOf(x3).toFixed(1)},${py(y3)}`;
    }
  }
  const baseY = Y(0); // 1x
  const areaD = `${curveD} L${xOf(1)},${baseY} L${xOf(0)},${baseY} Z`;
  const oneAt = Math.max(0, Math.min(1, (baseY - PT) / gh));

  const pos = (e) => {
    const r = wrap.current.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  /** Pointer drag, applied at most once per frame. */
  const startDrag = (e, apply) => {
    e.preventDefault();
    e.stopPropagation();
    svgRef.current?.focus({ preventScroll: true });
    dragging.current = true;
    setHover(null);
    let last = e, raf = 0;
    const flush = () => {
      raf = 0;
      apply(last);
    };
    const move = (ev) => {
      last = ev;
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const up = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        apply(last);
      }
      dragging.current = false;
      setTip(null);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const ph = dur > 0 ? local / dur : 0;

  const dragPoint = (e, i, base = points) => {
    setSelected(i);
    startDrag(e, (ev) => {
      const [x, y] = pos(ev);
      const next = base.map((p) => ({ ...p }));
      const p = next[i];
      const snap = !ev.ctrlKey && !ev.metaKey;
      if (i > 0 && i < n - 1 && !ev.shiftKey) {
        const lo = base[i - 1].u + 0.01, hi = base[i + 1].u - 0.01;
        let u = Math.max(lo, Math.min(hi, uOf(x)));
        if (snap && ph > lo && ph < hi && Math.abs(xOf(u) - xOf(ph)) < 6) u = ph;
        p.u = u;
      }
      let s = sOfY(y);
      if (snap && Math.abs(y - baseY) < 6) s = 1 / mul;
      p.s = r3(s);
      onChange(next);
      setTip({ x: xOf(p.u), y: yOfS(p.s), text: `${fmtX(p.s * mul)} · ${(p.u * dur).toFixed(2)}s` });
    });
  };

  const dragHandle = (e, i, side) => {
    const base = points;
    const h = handles[i];
    setSelected(i);
    startDrag(e, (ev) => {
      const [x, y] = pos(ev);
      const next = base.map((p) => ({ ...p }));
      const p = next[i];
      if (p.k !== 'free') Object.assign(p, { k: 'free', si: h.mi, so: h.mo, ii: h.ii, io: h.io, br: Math.abs(h.mi - h.mo) > 1e-6 });
      const du = side === 'out' ? base[i + 1].u - p.u : p.u - base[i - 1].u;
      const dxu = Math.max(0.02 * du, side === 'out' ? uOf(x) - p.u : p.u - uOf(x));
      const inf = Math.max(0.02, Math.min(1, dxu / du));
      const Lp = lg(p.s) + off;
      let slope = ((side === 'out' ? Linv(y) - Lp : Lp - Linv(y)) / dxu);
      slope = Math.max(-MAX_SLOPE, Math.min(MAX_SLOPE, slope));
      // a level handle is easy to hit: snap it flat
      if (!ev.ctrlKey && Math.abs(y - yOfS(p.s)) < 5) slope = 0;
      if (ev.altKey) p.br = true;
      if (side === 'out') {
        p.io = r3(inf);
        p.so = r3(slope);
        if (!p.br) p.si = p.so;
      } else {
        p.ii = r3(inf);
        p.si = r3(slope);
        if (!p.br) p.so = p.si;
      }
      onChange(next);
      setTip({ x, y, text: `${Math.round(inf * 100)}% influence` });
    });
  };

  const insertAt = (u, s) => {
    const next = points.map((p) => ({ ...p }));
    const i = next.findIndex((p) => p.u > u);
    if (i <= 0) return null;
    if (Math.abs(next[i - 1].u - u) < 0.012 || Math.abs(next[i].u - u) < 0.012) return null;
    next.splice(i, 0, { u, s: r3(s), k: 'auto' });
    addedAt.current = Date.now();
    onChange(next);
    return { i, next };
  };

  const remove = (i) => {
    if (i == null || i === 0 || i === n - 1) return;
    onChange(points.filter((_, k) => k !== i).map((p) => ({ ...p })));
    setSelected(null);
  };

  const nearLine = (x, y) => {
    const u = uOf(x);
    return u > 0.005 && u < 0.995 && x >= PL && y <= PT + gh && Math.abs(yOfS(curS(u)) - y) <= 8 ? u : null;
  };

  const onDown = (e) => {
    if (e.button !== 0) return;
    const [x, y] = pos(e);
    if (y > PT + gh) {
      // ruler: scrub the playhead
      const seek = (ev) => playback.seek(clip.start + uOf(pos(ev)[0]) * dur);
      startDrag(e, seek);
      seek(e);
      return;
    }
    const u = nearLine(x, y);
    if (u != null) {
      const r = insertAt(u, curS(u));
      if (r) dragPoint(e, r.i, r.next);
    } else setSelected(null);
  };

  const onMove = (e) => {
    if (dragging.current || e.target.dataset?.hit) {
      if (hover) setHover(null);
      return;
    }
    const [x, y] = pos(e);
    const u = nearLine(x, y);
    setHover(u == null ? null : { x: xOf(u), y: yOfS(curS(u)) });
  };

  const nudge = (i, du, factor) => {
    const next = points.map((p) => ({ ...p }));
    const p = next[i];
    if (du && i > 0 && i < n - 1) p.u = Math.max(next[i - 1].u + 0.01, Math.min(next[i + 1].u - 0.01, p.u + du));
    if (factor) p.s = r3(clampSpeed(p.s * mul * factor) / mul);
    onChange(next);
  };

  const onKey = (e) => {
    if (e.key === 'Escape') return setSelected(null);
    if (selected == null) return;
    const big = e.shiftKey;
    if (e.key === 'Delete' || e.key === 'Backspace') remove(selected);
    else if (e.key === 'ArrowUp') nudge(selected, 0, Math.pow(10, big ? 0.1 : 0.02));
    else if (e.key === 'ArrowDown') nudge(selected, 0, Math.pow(10, big ? -0.1 : -0.02));
    else if (e.key === 'ArrowLeft') nudge(selected, big ? -0.02 : -0.004, 0);
    else if (e.key === 'ArrowRight') nudge(selected, big ? 0.02 : 0.004, 0);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  // time ticks: about one every 60 px
  const rawStep = (dur * 60) / gw;
  const tStep = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s >= rawStep) || 600;
  const ticks = [];
  for (let t = 0; t <= dur + 1e-6; t += tStep) ticks.push(t);

  // handles of the selected point (none on holds, or into a hold segment)
  const sel = selected != null && selected < n ? selected : null;
  const handleDots = [];
  if (sel != null && !raw && points[sel].k !== 'hold') {
    const p = points[sel], h = handles[sel];
    const px = xOf(p.u), py = yOfS(p.s);
    const clampY = (v) => Math.max(PT, Math.min(PT + gh, v));
    if (sel > 0 && points[sel - 1].k !== 'hold') {
      const du = (p.u - points[sel - 1].u) * h.ii;
      handleDots.push({ side: 'in', x: xOf(p.u - du), y: clampY(Y(lg(p.s) + off - h.mi * du)), px, py });
    }
    if (sel < n - 1) {
      const du = (points[sel + 1].u - p.u) * h.io;
      handleDots.push({ side: 'out', x: xOf(p.u + du), y: clampY(Y(lg(p.s) + off + h.mo * du)), px, py });
    }
  }

  return (
    <div ref={wrap} className="relative w-full select-none" style={{ height: H }}>
      <svg
        ref={svgRef}
        width={width}
        height={H}
        tabIndex={0}
        role="application"
        aria-label="Speed curve"
        className="block rounded-lg outline-none"
        style={{ background: 'var(--s-bg)', touchAction: 'none', cursor: hover ? 'copy' : 'default' }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerLeave={() => setHover(null)}
        onDoubleClick={(e) => {
          const [x, y] = pos(e);
          if (y <= PT + gh) insertAt(uOf(x), sOfY(y));
        }}
        onKeyDown={onKey}
      >
        <defs>
          <linearGradient id={`${ids}l`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={PT} y2={PT + gh}>
            <stop offset="0" stopColor="#ffb057" />
            <stop offset={oneAt} stopColor="#ff6f96" />
            <stop offset="1" stopColor="#5ac8fa" />
          </linearGradient>
          <linearGradient id={`${ids}f`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={PT} y2={PT + gh}>
            <stop offset="0" stopColor="#ff9466" stopOpacity="0.34" />
            <stop offset={oneAt} stopColor="#ff6f96" stopOpacity="0.03" />
            <stop offset={oneAt} stopColor="#5ac8fa" stopOpacity="0.03" />
            <stop offset="1" stopColor="#5ac8fa" stopOpacity="0.3" />
          </linearGradient>
          <clipPath id={`${ids}c`}><rect x={PL} y={PT - 2} width={gw} height={gh + 4} /></clipPath>
        </defs>

        {GRID_SPEEDS.map((g) => (
          <g key={g}>
            <line x1={PL} x2={PL + gw} y1={Y(Math.log10(g))} y2={Y(Math.log10(g))} stroke={g === 1 ? 'var(--s-faint)' : 'var(--s-line)'} strokeDasharray={g === 1 ? '4 3' : undefined} strokeOpacity={g === 1 ? 1 : 0.7} />
            <text x={PL - 5} y={Y(Math.log10(g)) + 3} textAnchor="end" fontSize="9" fill={g === 1 ? 'var(--s-dim)' : 'var(--s-faint)'}>{fmtX(g)}</text>
          </g>
        ))}
        {ticks.map((t) => (
          <g key={t}>
            <line x1={xOf(t / dur)} x2={xOf(t / dur)} y1={PT} y2={PT + gh} stroke="var(--s-line)" strokeOpacity="0.35" />
            <text x={xOf(t / dur)} y={H - 7} textAnchor="middle" fontSize="9" fill="var(--s-faint)">{formatTime(t).replace(/^00:/, '')}</text>
          </g>
        ))}
        {/* ruler strip: drag to scrub */}
        <rect x={PL} y={PT + gh} width={gw} height={PB} fill="transparent" style={{ cursor: 'ew-resize' }} />

        <g clipPath={`url(#${ids}c)`} pointerEvents="none">
          <path d={areaD} fill={`url(#${ids}f)`} />
          <path d={curveD} fill="none" stroke={`url(#${ids}l)`} strokeWidth="2.25" strokeLinejoin="round" />
        </g>

        {local > 0 && local < dur && (
          <g pointerEvents="none">
            <line x1={xOf(ph)} x2={xOf(ph)} y1={PT} y2={PT + gh + 4} stroke="#fff" strokeOpacity="0.8" />
            <circle cx={xOf(ph)} cy={yOfS(curS(ph))} r="3" fill="#fff" />
          </g>
        )}

        {hover && <circle cx={hover.x} cy={hover.y} r="4.5" fill="none" stroke="#fff" strokeOpacity="0.7" strokeDasharray="2 2" pointerEvents="none" />}

        {handleDots.map((hd) => (
          <g key={hd.side}>
            <line x1={hd.px} y1={hd.py} x2={hd.x} y2={hd.y} stroke="#ffb3c6" strokeOpacity="0.8" strokeWidth="1.25" pointerEvents="none" />
            <circle cx={hd.x} cy={hd.y} r="10" fill="transparent" data-hit="1" style={{ cursor: 'move' }} onPointerDown={(e) => dragHandle(e, sel, hd.side)} />
            <circle cx={hd.x} cy={hd.y} r="3.5" fill="#ff6f96" stroke="#fff" strokeWidth="1.5" pointerEvents="none" />
          </g>
        ))}

        {points.map((p, i) => {
          const x = xOf(p.u), y = yOfS(p.s);
          const end = i === 0 || i === n - 1;
          return (
            <g key={i}>
              {sel === i && <circle cx={x} cy={y} r="10" fill="#ff6f96" fillOpacity="0.18" pointerEvents="none" />}
              <g pointerEvents="none"><KeyShape x={x} y={y} k={p.k} on={sel === i} /></g>
              <circle
                cx={x}
                cy={y}
                r="10"
                fill="transparent"
                data-hit="1"
                style={{ cursor: end ? 'ns-resize' : 'grab' }}
                onPointerDown={(e) => dragPoint(e, i)}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  // the second click of a double-click on the line lands on the point it just added
                  if (Date.now() - addedAt.current > 500) remove(i);
                }}
              >
                <title>{`${fmtX(p.s * mul)} at ${(p.u * dur).toFixed(2)}s`}</title>
              </circle>
            </g>
          );
        })}
      </svg>
      {tip && (
        <div
          className="absolute pointer-events-none px-1.5 py-0.5 rounded-md text-[11px] font-semibold tabular-nums whitespace-nowrap"
          style={{ left: Math.max(36, Math.min(width - 36, tip.x)), top: Math.max(0, tip.y - 30), transform: 'translateX(-50%)', background: 'rgba(10,10,12,.88)', color: '#fff', boxShadow: '0 2px 8px rgba(0,0,0,.4)' }}
        >
          {tip.text}
        </div>
      )}
    </div>
  );
}

/** Tiny glyph for a point's interpolation. */
function KindGlyph({ k }) {
  const d = {
    auto: 'M2 12 C6 12 10 4 14 4',
    ease: 'M2 12 C5 12 5 4 8 4 C11 4 11 12 14 12',
    linear: 'M2 12 L8 4 L14 12',
    hold: 'M2 11 H8 V5 H14',
  }[k];
  return (
    <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

const PRESET_NAMES = { montage: 'Montage', hero: 'Hero', bullet: 'Bullet', jumpcut: 'Jump cut', flashIn: 'Flash in', flashOut: 'Flash out', speedUp: 'Speed up', slowDown: 'Slow down' };
const CURVE_HELP = 'Click the line to add a point. Drag points to change speed and timing (snaps to 1x and the playhead; Shift: speed only; Ctrl: no snapping). Drag the handles of the selected point to shape the ramp, Alt breaks them. Double-click or Delete removes a point; arrow keys nudge it. Drag the time ruler to scrub.';
const MARKS = [0.1, 1, 2, 5, 10, 100];
const SLOWMO = [0.5, 0.33, 0.25, 0.1];
const RETIME_HELP = {
  none: 'Repeats or skips source frames. Fastest; slow motion can look steppy.',
  blend: 'Cross-fades neighbouring frames. Smoother, with some ghosting on fast motion.',
  flow: 'Creates brand-new in-between frames, for the smoothest slow motion.',
};
const RETIME_MODES = [['none', 'Sampling', Film], ['blend', 'Blending', Layers], ['flow', 'Optical flow', Wand2]];
// the card's info tip: what Smooth motion does, then each mode by name
const SMOOTH_INFO = (
  <>
    How in-between frames are made when the clip plays slower or faster than it was shot.
    {RETIME_MODES.map(([id, name]) => (
      <span key={id} className="block mt-1.5">
        <b>{name}:</b> {RETIME_HELP[id]}
      </span>
    ))}
  </>
);

/** Frame interpolation + one-click smooth slow motion. */
function SmoothMotionCard({ clip }) {
  const mode = clip.interp || 'none';
  const flowOk = typeof window !== 'undefined' && getRetimer()?.flowOk !== false;
  // one undo step: optical flow on, plus that constant speed
  const smooth = (v) => {
    const resolver = mediaResolver();
    S().commit((d) => {
      const c = findClip(d, clip.id);
      if (!c) return;
      c.interp = 'flow';
      if (c.ramp) ops.setRamp(d, clip.id, null);
      ops.setSpeed(d, clip.id, v, resolver);
    });
  };
  return (
    <Card title="Smooth motion" info={SMOOTH_INFO} defaultOpen={mode !== 'none'}>
      {/* icons only; each mode's name shows on hover, and what they do is in the info tip above */}
      <Segmented iconOnly value={mode} onChange={(v) => upd(clip, (c) => (c.interp = v))} options={RETIME_MODES} />
      {mode === 'flow' && !flowOk && <p className="text-[11px]" style={{ color: '#ffb340' }}>Optical flow isn’t available here, so Blending is used instead.</p>}
      {mode === 'flow' && flowOk && perfProfile().tier === 'low' && <p className="text-[11px]" style={{ color: 'var(--s-faint)' }}>Optical flow is heavy for this device: the preview may stutter. It works best on a computer.</p>}
      <SubLabel info="Slows the clip and turns on optical flow, in one step.">Smooth slow-mo</SubLabel>
      <div className="flex gap-1">
        {SLOWMO.map((v) => (
          <button key={v} type="button" className="st-btn sm flex-1 tabular-nums" aria-pressed={!clip.ramp && Math.abs(clip.speed - v) < 0.005 && mode === 'flow'} onClick={() => smooth(v)} title={`${Math.round(v * 100)}% speed with optical flow`}>
            {v}x
          </button>
        ))}
      </div>
    </Card>
  );
}

export function VideoSpeedTab({ clip }) {
  const [mode, setMode] = useState(null);
  const [selected, setSelected] = useState(null);
  const resolver = mediaResolver();
  const setSpeed = (v) => S().commit((d) => ops.setSpeed(d, clip.id, v, resolver), `${clip.id}:speed`);
  const raw = rampPoints(clip);
  const legacy = !!raw && !isCurveV2(raw);
  const points = useMemo(() => (raw ? toCurveV2(raw) : FLAT), [raw]);
  const preset = typeof clip.ramp === 'string' ? clip.ramp : clip.ramp?.preset || null;
  const srcLen = sourceLength(clip) || clip.duration;
  const markPos = (v) => ((Math.log10(v) + 1) / 3) * 100; // 0.1x .. 100x on a log scale
  const tab = mode || (clip.ramp ? 'curve' : 'normal');
  const setRamp = (r, coalesce) => S().commit((d) => ops.setRamp(d, clip.id, r), coalesce ? `${clip.id}:ramp` : undefined);
  const editPoints = (next) => setRamp({ v: 2, points: next }, true);
  const mul = clip.speed || 1;
  const sel = selected != null && selected < points.length ? selected : null;
  const sp = sel != null ? points[sel] : null;
  const isEnd = sel === 0 || sel === points.length - 1;
  const setPoint = (i, fn) => editPoints(points.map((p, k) => (k === i ? fn({ ...p }) : { ...p })));
  const local = useLocal(clip);
  const title = !clip.ramp ? 'Speed curve' : preset ? PRESET_NAMES[preset] || preset : 'Custom';

  const addAtPlayhead = () => {
    const u = clip.duration > 0 ? local / clip.duration : 0.5;
    const next = points.map((p) => ({ ...p }));
    const i = next.findIndex((p) => p.u > u);
    if (i <= 0 || Math.abs(next[i - 1].u - u) < 0.012 || Math.abs(next[i].u - u) < 0.012) return;
    next.splice(i, 0, { u, s: r3(rampAt(raw || points, u)), k: 'auto' });
    editPoints(next);
    setSelected(i);
  };

  const setKind = (k) => setPoint(sel, (p) => {
    for (const key of ['si', 'so', 'br', 'ii', 'io']) delete p[key];
    p.k = k;
    return p;
  });

  return (
    <div className="st-cards">
      <Segmented value={tab} onChange={(v) => {
        setMode(v);
        setSelected(null);
        if (v === 'normal' && clip.ramp) setRamp(null);
      }} options={[['normal', 'Normal', Gauge], ['curve', 'Curve', Spline]]} />

      {tab === 'normal' ? (
        <>
          <div className="st-card pad">
            <div className="flex items-end justify-between">
              <span className="text-[28px] font-bold leading-none tabular-nums">{Math.round(clip.speed * 100) / 100}<span className="text-[13px] ml-0.5" style={{ color: 'var(--s-dim)' }}>x</span></span>
              <span className="text-[11px] tabular-nums" style={{ color: 'var(--s-dim)' }}>
                {srcLen.toFixed(1)}s → <span style={{ color: 'var(--s-text)' }}>{clip.duration.toFixed(1)}s</span>
              </span>
            </div>
            <div className="relative pt-1 pb-4">
              <input type="range" className="st-range w-full" min={-1} max={2} step={0.001} value={Math.log10(clip.speed)} onChange={(e) => setSpeed(Math.round(Math.pow(10, Number(e.target.value)) * 100) / 100)} onDoubleClick={() => setSpeed(1)} />
              {MARKS.map((m) => (
                <button key={m} type="button" onClick={() => setSpeed(m)} className="absolute text-[11px] -translate-x-1/2 tabular-nums" style={{ left: `${markPos(m)}%`, top: 20, color: clip.speed === m ? 'var(--s-accent-text)' : 'var(--s-faint)' }}>
                  {m}x
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[12px]" style={{ color: 'var(--s-dim)' }}>Exact</span>
              <NumberBox value={Math.round(clip.speed * 100) / 100} suffix="x" width={64} onChange={(v) => setSpeed(Math.max(0.1, Math.min(100, v)))} />
            </div>
          </div>
          <div className="st-card">
            <div className="flex items-center gap-2 px-3 h-10">
              <span className="flex-1 text-[12px] font-semibold">Reverse</span>
              <Switch label="Reverse" checked={clip.reverse} onChange={(v) => upd(clip, (c) => (c.reverse = v))} />
            </div>
            {clip.kind === 'video' && (
              <div className="flex items-center gap-2 px-3 h-10 border-t" style={{ borderColor: 'var(--s-line)' }}>
                <span className="flex-1 text-[12px] font-semibold">Freeze frame</span>
                <button type="button" className="st-btn sm" onClick={edit.freezeFrame}><Snowflake className="w-3.5 h-3.5" />Add at playhead</button>
              </div>
            )}
          </div>
          {clip.freeze && <p className="text-[11px]" style={{ color: 'var(--s-faint)' }}>This clip is a freeze frame.</p>}
        </>
      ) : (
        <>
          <TileGrid
            cols={4}
            value={preset}
            onChange={(id) => {
              setSelected(null);
              setRamp({ v: 2, preset: id, points: structuredClone(CURVE_PRESETS[id]) });
            }}
            items={Object.keys(CURVE_PRESETS).map((id) => ({ id, label: PRESET_NAMES[id], art: <span className="w-12"><RampGraph points={CURVE_PRESETS[id]} height={20} /></span> }))}
          />

          <div className="st-card pad">
            <div className="flex items-center gap-2">
              <span className="flex-1 flex items-center gap-1 text-[12px] font-semibold min-w-0">
                <span className="truncate">{title}</span>
                <InfoTip>{CURVE_HELP}</InfoTip>
              </span>
              <span className="text-[11px] tabular-nums px-1.5 h-5 rounded-md flex items-center" style={{ background: 'var(--s-bg)', color: 'var(--s-dim)' }} title="Speed at the playhead">
                {fmtX(rateAt(clip, local) || mul)}
              </span>
              <CardAction title="Reset to a flat curve" onClick={() => { setSelected(null); setRamp({ v: 2, points: structuredClone(FLAT) }); }}><ResetIcon className="w-3.5 h-3.5" /></CardAction>
            </div>

            <SpeedCurveEditor clip={clip} points={points} raw={legacy ? raw : null} onChange={editPoints} selected={sel} setSelected={setSelected} />

            {sp ? (
              <div className="rounded-lg p-2 flex flex-col gap-2" style={{ background: 'var(--s-bg)', border: '1px solid var(--s-line)' }}>
                <div className="flex items-center gap-1">
                  <div className="flex flex-1 gap-0.5 p-0.5 rounded-md" style={{ background: 'var(--s-raised)' }}>
                    {CURVE_KINDS.map(([k, label]) => {
                      const on = sp.k === k;
                      const off = k === 'hold' && sel === points.length - 1;
                      return (
                        <button
                          key={k}
                          type="button"
                          disabled={off}
                          aria-pressed={on}
                          title={off ? 'The last point has nothing to hold to' : `${label} interpolation`}
                          onClick={() => setKind(k)}
                          className="flex-1 h-7 rounded flex items-center justify-center gap-1 text-[11px] font-medium transition-colors disabled:opacity-40"
                          style={{ background: on ? 'var(--s-hover)' : 'transparent', color: on ? 'var(--s-text)' : 'var(--s-dim)', boxShadow: on ? 'inset 0 0 0 1px var(--s-line-strong)' : 'none' }}
                        >
                          <KindGlyph k={k} />
                          {label}
                        </button>
                      );
                    })}
                  </div>
                  <button type="button" className="st-btn sm ghost icon" disabled={isEnd} onClick={() => { editPoints(points.filter((_, k) => k !== sel)); setSelected(null); }} title="Delete point" aria-label="Delete point">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px]" style={{ color: 'var(--s-dim)' }}>Speed</span>
                  <NumberBox value={Math.round(sp.s * mul * 100) / 100} suffix="x" width={58} onChange={(v) => setPoint(sel, (p) => ((p.s = r3(clampSpeed(v) / mul)), p))} />
                  <span className="text-[11px] ml-auto" style={{ color: 'var(--s-dim)' }}>At</span>
                  <NumberBox
                    value={Math.round(sp.u * clip.duration * 100) / 100}
                    suffix="s"
                    width={58}
                    disabled={isEnd}
                    onChange={(v) => setPoint(sel, (p) => {
                      const lo = points[sel - 1].u + 0.01, hi = points[sel + 1].u - 0.01;
                      p.u = Math.max(lo, Math.min(hi, v / Math.max(0.01, clip.duration)));
                      return p;
                    })}
                  />
                </div>
                {sp.k === 'ease' && (
                  <Row label="Ease" value={Math.round((sp.ii ?? 0.45) * 100)} min={5} max={100} suffix="%" onChange={(v) => setPoint(sel, (p) => ((p.ii = p.io = Math.max(0.05, Math.min(1, v / 100))), p))} />
                )}
                {sp.k === 'free' && (
                  <p className="text-[11px]" style={{ color: 'var(--s-faint)' }}>Shaped by hand. Pick an interpolation above to go back to automatic handles.</p>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <button type="button" className="st-btn sm" onClick={addAtPlayhead} title="Add a speed point at the playhead"><Plus className="w-3.5 h-3.5" />Point at playhead</button>
                <span className="text-[11px]" style={{ color: 'var(--s-faint)' }}>or click the line</span>
              </div>
            )}

            <div className="flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--s-dim)' }}>
              <span>Source {srcLen.toFixed(2)}s</span>
              <span>Timeline {clip.duration.toFixed(2)}s</span>
            </div>
          </div>
        </>
      )}

      {!clip.freeze && clip.kind === 'video' && <SmoothMotionCard clip={clip} />}
    </div>
  );
}
