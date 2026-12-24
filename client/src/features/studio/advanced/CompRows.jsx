'use client';

import { hasSoftPoints } from '@framity/shared/studio/maskShape';
import { shownName } from '../spelling';
import { LiquifyButtons, LutPick, WordsField } from '../components/inspector/EffectControls/rows';
import { switchOn } from '../engine/visibility';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown, ChevronLeft, ChevronRight, Diamond, Eye, EyeOff, Film, Ghost, Image as ImageIcon, Layers2, Link2, Link2Off, Lock, LockOpen, Music, Shapes, Sparkles, SquareStack, Timer, Type, Frame, Crosshair, Equal, Wind, CircleAlert, Box, Camera, Lightbulb, Sun,
} from 'lucide-react';
import { EXPRESSION_PRESETS, checkExpression, exprError } from '../engine/expressions';
import { useShownTime, useStudio } from '../store';
import { editTextOnCanvas } from '../actions';
import * as ops from '../ops';
import { formatTime, valueAt } from '../model';
import { BLEND_MODES } from '../engine/catalog';
import { askText, openMenu } from '../components/ui';
import { textAt } from '../engine/expressions';
import { collapseBlock } from '../engine/collapse';
import { KIND_COLORS } from '../components/Timeline';
import { KeyframeIcon } from '../components/inspector/keyframes/KeyframeIcon';
import { sideKind } from '../components/inspector/keyframes/ease';
import {
  MATTE_MODES, commitComp, mutateComp, setMatte, toCompTime, toggleKeyAt, toggleStopwatch, setExpression, setMaskField, duplicateEffect, moveEffect, removeEffect, resetEffect, setEffect, setBasicEffect, resetBasicEffect, removeBasicEffect, resetTransform, setShapeOp,
} from './comp';
import { CurveEditor } from './CurveEditor';
import { ExprEditor, exprNames } from './ExprEditor';
import { ShaderButton } from './ShaderPanel';
import { PaintButton } from '../ui-kit/paint';
import { MASK_MODES } from '../model';
import { ADDABLE, addItem, duplicateItem, groupItem, moveItem, newItem, removeItem, setItem, ungroupItem } from '@framity/shared/studio/shapeItems';
import { DEFAULTS, Scrub, exprRef, propsFor, units } from './layerProps';
import { FX_GROUP, leavesOf } from './propGroups';
import { S, near } from './compShared';

/** The Parent column's pick whip icon (a spiral), drawn in the button's colour. */
const ParentIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 8.78 7.22" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="0.9" aria-hidden>
    <path d="M8.04.81c.8,2.35-.45,4.91-2.81,5.72-1.88.64-3.93-.36-4.57-2.24C.14,2.78.94,1.14,2.45.62c1.21-.41,2.52.24,2.93,1.44.33.96-.18,2.01-1.15,2.34-.77.27-1.61-.14-1.87-.92-.21-.61.11-1.28.73-1.49.5-.17,1.03.09,1.2.58" />
  </svg>
);
const KIND_ICONS = { camera: Camera, light: Lightbulb, model: Box, video: Film, image: ImageIcon, gif: ImageIcon, audio: Music, text: Type, shape: Shapes, sticker: Sparkles, compound: Layers2, adjustment: SquareStack, null: Crosshair, color: Frame };

/** Times of all keyframes of a property (its keys share one row). */
function keyTimes(clip, prop) {
  const out = [];
  for (const k of prop.keys) for (const f of clip.keyframes?.[k] || []) if (!out.some((t) => near(t, f.t))) out.push(f.t);
  return out.sort((a, b) => a - b);
}

export function LayerRow({ row, ctx }) {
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
  const hasFx = !!(clip.effects?.length || clip.gfx?.length);
  const S2 = useStudio.getState;

  const twirl = (e) => {
    e.stopPropagation();
    // Ctrl + click: with everything in it, as in After Effects
    if (e.ctrlKey || e.metaKey) ctx.openWhole(clip, !twirled);
    else ctx.setOpen((o) => ({ ...o, [clip.id]: o[clip.id] ? undefined : 'all' }));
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

  const hidden = switchOn(clip, layer.track, 'hidden');
  const soloOn = switchOn(clip, layer.track, 'solo');
  const left = xOf(clip.start);
  const width = Math.max(2, clip.duration * pps);
  return (
    <div data-dragging={ctx.drop?.ids?.includes(clip.id) || undefined} className={`ae-row layer ${selected ? 'sel' : ''} ${hidden || (ctx.soloed && !audio && !soloOn) ? 'off' : ''}`} data-layer={clip.id} data-layer-row={clip.id} onContextMenu={(e) => ctx.layerMenu(e, layer)}>
      <div className="ae-cell" style={{ width: outlineW }}>
        <span className="ae-col-sw">
          {!audio ? (
            <button type="button" className="ae-sw" aria-pressed={!hidden} onClick={() => ctx.toggleSwitch(clip, 'hidden')} title={hidden ? 'Show the layer' : ctx.soloed && !soloOn ? 'Not shown: another layer is soloed' : 'Hide the layer (video switch)'} aria-label={hidden ? 'Show the layer' : 'Hide the layer'}>
              {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            </button>
          ) : <span className="ae-sw" />}
          <button type="button" className="ae-sw solo" aria-pressed={soloOn} onClick={() => ctx.toggleSwitch(clip, 'solo')} title="Solo: show only soloed layers">
            <span className="st-solo-box" />
          </button>
          <button type="button" className="ae-sw" aria-pressed={!!clip.locked} onClick={() => ctx.toggleSwitch(clip, 'locked')} title={clip.locked ? 'Unlock' : 'Lock'} aria-label={clip.locked ? 'Unlock the layer' : 'Lock the layer'}>
            {clip.locked ? <Lock className="w-3 h-3" /> : <LockOpen className="w-3 h-3 opacity-30" />}
          </button>
        </span>
        <span className="ae-col-num" onPointerDown={(e) => ctx.startReorder(e, layer)}>
          <span className="ae-label" style={{ background: color }} />
          {layer.index}
        </span>
        <span className="ae-col-name" onPointerDown={(e) => ctx.startReorder(e, layer)} onDoubleClick={() => (clip.kind === 'compound' ? ctx.openComp(clip.id) : ctx.rename(clip))} title={clip.kind === 'compound' ? 'Double-click to open the composition; drag to restack' : 'Double-click to rename; drag to restack'}>
          <button type="button" className="ae-twirl" onPointerDown={(e) => e.stopPropagation()} onClick={twirl} aria-expanded={twirled} aria-label="Show properties" title={`${twirled ? 'Hide properties' : 'Show properties'}. Ctrl + click: all of its groups too`}>
            {twirled ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
          <Icon className="w-3.5 h-3.5 shrink-0 opacity-70" />
          <span className="truncate">{clip.name || clip.kind}</span>
          {clip.guide && <span className="ae-badge" title="Guide layer: not exported">guide</span>}
          {layer.track.main && comp.magnetic && <span className="ae-badge" title="On the magnetic main track">main</span>}
        </span>
        <span className="ae-col-sw2" data-five={clip.kind === 'compound' || undefined}>
          <button type="button" className="ae-sw" aria-pressed={!!clip.shy} onClick={() => ctx.toggleSwitch(clip, 'shy')} title="Shy: hide from the timeline when shy layers are hidden">
            <Ghost className={`w-3 h-3 ${clip.shy ? '' : 'opacity-25'}`} />
          </button>
          {!audio ? (
            <>
              {clip.kind === 'compound' && (
                <button type="button" className="ae-sw" aria-pressed={!!clip.collapse} onClick={() => ctx.toggleSwitch(clip, 'collapse')}
                  title={clip.collapse ? (collapseBlock(clip) ? `Collapsed, but drawn as one flat picture because ${collapseBlock(clip)}` : 'Collapsed: its layers are part of this composition. Click to turn off') : 'Collapse: its layers join this composition, stay sharp when scaled up and share its 3D camera'}>
                  <Sun className={`w-3 h-3 ${!clip.collapse ? 'opacity-25' : collapseBlock(clip) ? 'opacity-50' : ''}`} />
                </button>
              )}
              <button type="button" className="ae-sw" aria-pressed={!clip.fxOff} disabled={!hasFx} onClick={() => ctx.toggleSwitch(clip, 'fxOff')} title={clip.fxOff ? 'Turn effects on' : 'Turn effects off'}>
                <Sparkles className={`w-3 h-3 ${hasFx && !clip.fxOff ? '' : 'opacity-25'}`} />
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
            <button type="button" className="ae-col-mode ae-pick" data-default={(!clip.blend || clip.blend === 'normal') && !clip.preserve || undefined} onClick={modeMenu} title="Blending mode">
              {clip.preserve ? 'T · ' : ''}{BLEND_MODES.find(([v]) => v === (clip.blend || 'normal'))?.[1] || 'Normal'}
            </button>
            <button type="button" className="ae-col-mat ae-pick" data-default={!clip.matte || undefined} onClick={matteMenu} title={matte ? `Track matte from ${matte.name || matte.kind}` : 'Track matte'}>
              {clip.matte ? MATTE_MODES.find(([m]) => m === clip.matte.mode)?.[1].replace(' matte', '').replace('inverted', 'inv.') : 'None'}
            </button>
            <span className="ae-col-parent">
              <button type="button" className="ae-whip-btn" onPointerDown={(e) => ctx.startWhip(e, clip)} title="Pick whip: drag onto a layer to make it this layer's parent" aria-label="Pick whip">
                <ParentIcon className="w-3 h-3" />
              </button>
              <button type="button" className="ae-pick flex-1 min-w-0" data-default={!parent || undefined} onClick={parentMenu} title="Parent layer">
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
          onDoubleClick={() => (clip.kind === 'compound' ? ctx.openComp(clip.id) : clip.kind === 'text' ? editTextOnCanvas(clip.id) : undefined)}
        >
          <span className="ae-bar-name">{clip.name || clip.kind}</span>
        </div>
        {(clip.markers || []).filter((m) => m.t >= -1e-4 && m.t <= clip.duration + 1e-4).map((m) => (
          <button key={m.id} type="button" className="ae-lmarker" style={{ left: xOf(clip.start + m.t), color: m.color }} title={`${m.label} · click to go there, drag to move, right-click for more`} aria-label={`Marker ${m.label}`}
            onPointerDown={(e) => ctx.onMarkerDown(e, clip, m)}
            onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); ctx.markerMenu(e, clip, m); }} />
        ))}
      </div>
    </div>
  );
}

/** Where a row starts: one step per group it is in (the step is smaller on narrow screens: advanced.css). */
const indent = (depth) => ({ '--d': depth });

export function PropRow({ clip, prop, name, depth, ctx }) {
  if (prop.static) return <StaticParam clip={clip} prop={prop} depth={depth} ctx={ctx} />;
  return <ValueRow clip={clip} prop={prop} name={name} depth={depth} ctx={ctx} />;
}

/** A group's title row: Text, Effects, an effect, a mask, a shape's item... */
export function GroupRow({ row, ctx }) {
  const { group } = row;
  const Row = group.type === 'effect' ? EffectHeader : group.type === 'basic' ? BasicEffectHeader : group.type === 'item' ? ItemHeader : group.type === 'mask' ? MaskHeader : PlainHeader;
  return <Row clip={row.layer.clip} group={group} open={row.open} depth={row.depth} ctx={ctx} />;
}

/** What every title row shares: the arrow, the name and, while closed, dots where its keyframes are. */
function HeaderRow({ clip, group, open, depth, ctx, label = group.label, before, after, menu, onName, title, ...data }) {
  const toggle = (e) => ctx.toggleGroup(clip, group, !open, e.ctrlKey || e.metaKey);
  const props = leavesOf(group).filter((p) => p.keys.length);
  const animated = props.filter((p) => p.keys.some((k) => clip.keyframes?.[k]?.length));
  const dots = open ? [] : [...new Set(animated.flatMap((p) => keyTimes(clip, p)).map((t) => t.toFixed(4)))];
  return (
    <div className={`ae-row prop ${group.top ? 'fxgroup' : 'fxhead'}`} data-group={group.id} onContextMenu={menu || ((e) => e.preventDefault())} {...data}>
      <div className="ae-cell prop" style={{ width: ctx.outlineW }}>
        <span className="ae-prop-indent" style={indent(depth)} />
        <button type="button" className="ae-twirl" onClick={toggle} aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} ${label}`} title="Ctrl + click: everything inside too">
          {open ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
        </button>
        {before}
        <span className={group.top ? 'ae-fx-group' : 'ae-fx-name'} title={title || label} onClick={onName || toggle}>{label}</span>
        {!open && animated.length > 0 && <span className="ae-fx-badge" title={`${animated.length} animated ${animated.length === 1 ? 'property' : 'properties'}`}>◆ {animated.length}</span>}
        <span className="flex-1" />
        {after}
      </div>
      <div className="ae-lane">
        {dots.map((t) => <span key={t} className="ae-keydot" style={{ left: ctx.xOf(clip.start + Number(t)) }} />)}
      </div>
    </div>
  );
}

/** A group with nothing to switch: Text, Transform, Effects, Path Options, Trim Paths... */
function PlainHeader(props) {
  const { clip, group, ctx } = props;
  const run = (fn) => commitComp(ctx.path, fn);
  let after = null, menu;
  if (group.type === FX_GROUP) after = <button type="button" className="ae-pick" onClick={(e) => ctx.effectBrowser(e, [clip.id])} title="Add an effect to this layer">+ Add</button>;
  else if (group.type === 'transform' && !['camera', 'light'].includes(clip.kind)) after = <button type="button" className="ae-pick" disabled={clip.locked} onClick={() => run((cd) => resetTransform(cd, clip.id, DEFAULTS))} title="Put position, scale, rotation and opacity back as they were (their keyframes go too)">Reset</button>;
  else if (group.type === 'contents') after = <button type="button" className="ae-pick" onClick={(e) => openMenu(e, ctx.contentsItems(clip))} title="Add to this shape">+ Add</button>;
  else if (group.type === 'masks') after = <button type="button" className="ae-pick" onClick={(e) => openMenu(e, ctx.maskItems(clip))} title="Add a mask to this layer">+ Add</button>;
  else if (group.operator) {
    menu = (e) => openMenu(e, [{ label: `Remove ${group.label}`, danger: true, onClick: () => run((cd) => setShapeOp(cd, clip.id, group.operator, false)) }]);
    after = <button type="button" className="ae-pick" onClick={menu} title={`Remove ${group.label}`} aria-label={`${group.label}: more`}>•••</button>;
  }
  return <HeaderRow {...props} menu={menu} after={after}
    before={null} label={group.label} title={group.type === FX_GROUP ? `Effects: ${group.count}` : undefined} />;
}

/** An effect's switch, on its title row. */
const FxSwitch = ({ on, onChange }) => (
  <button type="button" className="ae-sw" aria-pressed={on} onClick={() => onChange(!on)} title={on ? 'Turn the effect off' : 'Turn the effect on'} aria-label={on ? 'Turn the effect off' : 'Turn the effect on'}>
    <Sparkles className={`w-3 h-3 ${on ? '' : 'opacity-25'}`} />
  </button>
);

/** An effect's title row: on / off, name, and its menu (reset, reorder, duplicate, delete). */
function EffectHeader(props) {
  const { clip, group, ctx } = props;
  const e = group.prop.effect;
  const run = (fn) => commitComp(ctx.path, fn);
  const reset = () => run((cd) => resetEffect(cd, clip.id, e.id));
  const menu = (ev) => openMenu(ev, [
    { label: 'Reset', onClick: reset },
    { label: 'Duplicate', onClick: () => run((cd) => duplicateEffect(cd, clip.id, e.id)) },
    { label: 'Move up', disabled: clip.gfx[0]?.id === e.id, onClick: () => run((cd) => moveEffect(cd, clip.id, e.id, -1)) },
    { label: 'Move down', disabled: clip.gfx[clip.gfx.length - 1]?.id === e.id, onClick: () => run((cd) => moveEffect(cd, clip.id, e.id, 1)) },
    '-',
    { label: 'Delete effect', danger: true, onClick: () => run((cd) => removeEffect(cd, clip.id, e.id)) },
  ]);
  return <HeaderRow {...props} menu={menu} data-off={e.enabled === false || undefined}
    before={<FxSwitch on={e.enabled !== false} onChange={(on) => run((cd) => setEffect(cd, clip.id, e.id, { enabled: on }))} />}
    after={<>
      <button type="button" className="ae-pick" onClick={reset} title="Reset the effect">Reset</button>
      <button type="button" className="ae-pick" onClick={menu} title="Reset, reorder, duplicate or delete" aria-label={`${group.label}: more`}>•••</button>
    </>} />;
}

/** The same for a simple effect (one intensity, maybe a mode). */
function BasicEffectHeader(props) {
  const { clip, group, ctx } = props;
  const e = group.effect;
  const run = (fn) => commitComp(ctx.path, fn);
  const reset = () => run((cd) => resetBasicEffect(cd, clip.id, e.id));
  const menu = (ev) => openMenu(ev, [
    { label: 'Reset', onClick: reset },
    '-',
    { label: 'Delete effect', danger: true, onClick: () => run((cd) => removeBasicEffect(cd, clip.id, e.id)) },
  ]);
  return <HeaderRow {...props} menu={menu} data-off={e.enabled === false || undefined}
    before={<FxSwitch on={e.enabled !== false} onChange={(on) => run((cd) => setBasicEffect(cd, clip.id, e.id, { enabled: on }))} />}
    after={<>
      <button type="button" className="ae-pick" onClick={reset} title="Reset the effect">Reset</button>
      <button type="button" className="ae-pick" onClick={menu} title="Reset or delete" aria-label={`${group.label}: more`}>•••</button>
    </>} />;
}

/** A mask's title row: its mode, Inverted, and editing it in the viewer. */
function MaskHeader(props) {
  const { clip, group, ctx } = props;
  return <HeaderRow {...props} menu={(e) => ctx.propMenu(e, clip, group.prop)} after={<MaskControls clip={clip} mask={group.mask} ctx={ctx} />} />;
}

/** An item of a shape's contents: fold, show / hide, name, and its menu. */
function ItemHeader(props) {
  const { clip, group: node, ctx } = props;
  const { item } = node.prop;
  const picked = useStudio((s) => s.activeItem?.itemId === item.id);
  const group = item.type === 'group';
  const run = (fn) => commitComp(ctx.path, (cd) => fn(cd.clips.find((c) => c.id === clip.id)));
  const pick = () => (S().select([clip.id]), S().setActiveItem({ clipId: clip.id, itemId: item.id }));
  const menu = (e) => openMenu(e, [
    group && { label: 'Add to this group', items: ADDABLE().map(([what, label]) => ({ label, onClick: () => run((c) => addItem(c, newItem(what), { into: item.id })) })) },
    { label: 'Rename…', onClick: async () => {
      const name = await askText({ title: 'Rename', label: 'Name', value: node.label });
      if (name) run((c) => setItem(c, item.id, { name }));
    } },
    { label: 'Duplicate', onClick: () => run((c) => duplicateItem(c, item.id)) },
    { label: 'Move up', onClick: () => run((c) => moveItem(c, item.id, -1)) },
    { label: 'Move down', onClick: () => run((c) => moveItem(c, item.id, 1)) },
    group ? { label: 'Ungroup', onClick: () => run((c) => ungroupItem(c, item.id)) } : { label: 'Put in a group', onClick: () => run((c) => groupItem(c, item.id)) },
    '-',
    { label: 'Delete', danger: true, onClick: () => run((c) => removeItem(c, item.id)) },
  ].filter(Boolean));
  return <HeaderRow {...props} menu={menu} onName={pick} data-off={item.on === false || undefined} data-picked={picked || undefined}
    before={(
      <button type="button" className="ae-sw" aria-pressed={item.on !== false} onClick={() => run((c) => setItem(c, item.id, { on: item.on === false }))} title={item.on === false ? 'Show' : 'Hide'}>
        {item.on === false ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
      </button>
    )}
    after={<button type="button" className="ae-pick" onClick={menu} title="Add, rename, reorder, group or delete" aria-label={`${node.label}: more`}>•••</button>} />;
}

/** A parameter that isn't keyframed: colour, menu, checkbox or layer. */
function StaticParam({ clip, prop, depth, ctx }) {
  const { path, outlineW, layers } = ctx;
  // an effect parameter, or a setting kept on the clip (3D material, camera, light)
  const p = prop.field || prop.param, e = prop.effect || prop.basic;
  const ctl = prop.control;
  const label = ctl ? p.label : shownName(p.label); // a control keeps the name it was given
  const v = prop.item ? prop.item[p.key] ?? p.options[0][0] : ctl ? ctl.value : prop.field ? clip[p.obj]?.[p.key] ?? p.defaults?.[p.key] : e.params[p.key];
  const set = prop.item ? (value) => commitComp(path, (cd) => setItem(cd.clips.find((x) => x.id === clip.id), prop.item.id, { [p.key]: value }))
    : ctl ? (value) => commitComp(path, (cd) => (cd.clips.find((x) => x.id === clip.id).controls.find((x) => x.id === ctl.id).value = value))
    : prop.field
    ? (value) => commitComp(path, (cd) => {
      const c = cd.clips.find((x) => x.id === clip.id);
      if (c) c[p.obj] = { ...(c[p.obj] || {}), [p.key]: value };
    }, `${p.obj}.${p.key}`)
    : (value) => commitComp(path, (cd) => (prop.basic ? setBasicEffect : setEffect)(cd, clip.id, e.id, { params: { [p.key]: value } }), `gfx.${e.id}.${p.key}`);
  let control = null;
  if (p.type === 'curve') {
    return (
      <div className="ae-row prop" style={{ height: 'auto' }}>
        <div className="ae-cell prop" style={{ width: outlineW, alignItems: 'flex-start', padding: '6px' }}>
          <span className="ae-prop-indent" data-still style={indent(depth)} />
          <CurveEditor value={v} onChange={(curve) => set(curve)} />
        </div>
        <div className="ae-lane" />
      </div>
    );
  }
  if (p.type === 'code') control = <ShaderButton className="ae-pick" effect={e} onApply={(params) => commitComp(path, (cd) => setEffect(cd, clip.id, e.id, { params }), `gfx.${e.id}.source`)} />;
  else if (p.type === 'value') control = <Scrub value={Number(v) || 0} units={{ to: (x) => x, from: (d) => Math.max(p.min ?? -Infinity, Math.min(p.max ?? Infinity, d)), step: p.step || 0.5 }} onChange={(x) => set(x)} />;
  else if (p.type === 'words') control = <WordsField value={v} label={label} onChange={set} />;
  else if (p.type === 'lut') control = <LutPick className="ae-pick" value={v} onPick={set} />;
  else if (p.type === 'strokes') control = <LiquifyButtons className="ae-pick" clip={clip} effect={e} />;
  else if (p.type === 'gradient') control = <PaintButton value={v} onChange={set} label={label} allowNone={false} width={110} height={14} />;
  else if (p.type === 'color') control = <input type="color" className="ae-color" value={v || '#000000'} onChange={(ev) => set(ev.target.value)} aria-label={label} />;
  else if (p.type === 'checkbox') control = <label className="ae-check"><input type="checkbox" checked={!!v} onChange={(ev) => set(ev.target.checked ? 1 : 0)} />{v ? 'On' : 'Off'}</label>;
  else if (p.type === 'select') {
    control = (
      <button type="button" className="ae-pick" onClick={(ev) => openMenu(ev, p.options.map(([ov, ol]) => ({ label: `${ov === v ? '✓  ' : '    '}${shownName(ol)}`, onClick: () => set(ov) })))}>
        {shownName(p.options.find(([ov]) => ov === v)?.[1] || p.options[0][1])}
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
    <div className="ae-row prop" {...(ctl ? { 'data-prop-ref': clip.id, 'data-prop-id': prop.id } : {})}>
      <div className="ae-cell prop" style={{ width: outlineW }}>
        <span className="ae-prop-indent" data-still style={indent(depth)} />
        <span className="ae-prop-label" onContextMenu={ctl ? (ev) => ctx.propMenu(ev, clip, prop) : undefined}>{label}</span>
        <span className="ae-prop-values">{control}</span>
      </div>
      <div className="ae-lane" />
    </div>
  );
}

function ValueRow({ clip, prop, name = prop.label, depth, ctx }) {
  const { comp, path, W, H, fps, outlineW, xOf, keySel } = ctx;
  const ct = useShownTime((v) => toCompTime(comp, v));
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

  const change = (fn, mode) => {
    if (clip.locked) return;
    if (mode === 'start') S().checkpoint();
    if (mode === 'commit') commitComp(path, fn);
    else mutateComp(path, fn);
  };
  const setValue = (key, v, mode) => change((cd) => ops.setAnimated(cd, clip.id, key, v, lt), mode);
  const linked = clip.scaleLink !== false;
  const setScale = (axis, v, mode) => change((cd) => ops.setScale(cd, clip.id, axis, v, lt, linked), mode);

  return (
    <div className="ae-row prop" data-prop-ref={clip.id} data-prop-id={prop.id}>
      <div className="ae-cell prop" style={{ width: outlineW }}>
        <span className="ae-prop-indent" data-leaf style={indent(depth)} />
        <button
          type="button"
          className="ae-stopwatch"
          aria-label={animated ? `${prop.label}: stop animating` : `${prop.label}: animate`}
          aria-pressed={animated}
          disabled={clip.locked}
          onClick={(e) => commitComp(path, (cd) => (e.altKey && prop.param?.type !== 'point' ? setExpression(cd, clip.id, prop.id, expr ? null : {}) : toggleStopwatch(cd, clip.id, prop.keys, lt)))}
          title={animated ? 'Stop animating (removes the keyframes). Alt+click: expression' : 'Animate: add a keyframe here. Alt+click: expression'}
        >
          <Timer className="w-3 h-3" />
        </button>
        <span className="ae-prop-label" data-graph={inGraph || undefined} onClick={() => (prop.path && !prop.mask ? (S().select([clip.id]), prop.item && S().setActiveItem({ clipId: clip.id, itemId: prop.item.id })) : prop.path ? (S().select([clip.id]), S().setActiveMask({ clipId: clip.id, maskId: prop.mask.id })) : prop.paint || prop.hold ? undefined : ctx.setGraphSel({ id: clip.id, prop: prop.id }))} onContextMenu={(e) => ctx.propMenu(e, clip, prop)} title="Click: show in the Graph Editor. Right-click: expression and more">
          {expr && <Equal className="w-3 h-3 inline -mt-px mr-0.5" style={{ color: exprOn ? '#ff6b6b' : 'var(--s-faint)' }} />}{name}
        </span>
        <span className="ae-prop-values">
          {prop.sourceText ? (
            <button type="button" className="ae-pick ae-src-text" disabled={clip.locked || exprOn} onClick={() => editTextOnCanvas(clip.id)}
              title={exprOn ? 'An expression writes this text' : animated ? 'Click to type: it changes the keyframe at the playhead, or adds one there. The words stay until the next keyframe' : 'Click to type in the viewer. The stopwatch animates the words; Alt+click it for an expression'}>
              {textAt(clip, lt) || 'Empty'}
            </button>
          ) : prop.path ? <span className="ae-src-text" title={prop.mask ? 'Click Edit on the mask, then drag its points in the viewer; a keyframe at another time morphs between them' : 'Drag the points in the viewer; a keyframe at another time morphs between them. Morph into another shape: Inspector > Morph'}>{animated ? 'Morphing' : 'Outline'}</span> : prop.paint ? (
            <PaintButton value={valueAt(clip, prop.keys[0], lt)} label={prop.label} allowNone={prop.keys[0] === 'shape.fill'} width={44} height={14}
              onChange={(v) => !clip.locked && commitComp(path, (cd) => ops.setAnimated(cd, clip.id, prop.keys[0], v, lt), `${clip.id}:${prop.keys[0]}`)} />
          ) : prop.control?.type === 'dropdown' ? (
            <button type="button" className="ae-pick" disabled={clip.locked || exprOn} onClick={(e) => openMenu(e, [
              ...(prop.control.items || []).map((label, i) => ({ label: `${Math.round(valueAt(clip, prop.id, lt)) === i + 1 ? '✓  ' : '    '}${label}`, onClick: () => setValue(prop.id, i + 1, 'commit') })),
              '-',
              { label: 'Edit items…', onClick: () => ctx.editItems(clip, prop.control) },
            ])}>
              {prop.control.items?.[Math.round(valueAt(clip, prop.id, lt)) - 1] || 'None'}
            </button>
          ) : prop.id === 'scale' ? (
            <>
              <button type="button" className="ae-link" aria-pressed={linked} disabled={clip.locked || exprOn} aria-label="Link Scale X and Y"
                onClick={(e) => commitComp(path, (cd) => ops.linkScale(cd.clips.find((x) => x.id === clip.id), e.altKey || !linked, e.altKey))}
                title={linked ? 'Scale X and Y are linked: they change together and keep their proportions. Click to unlink them. Alt+click: make them equal' : 'Scale X and Y are set apart. Click to link them. Alt+click: link them and make them equal'}>
                {linked ? <Link2 className="w-3 h-3" /> : <Link2Off className="w-3 h-3" />}
              </button>
              {[['scale', 'x'], ['scaleY', 'y']].map(([key, axis]) => (
                <Scrub key={key} label={`Scale ${axis.toUpperCase()}`} value={valueAt(clip, key, lt)} units={units('scale', frame, prop)} disabled={clip.locked || exprOn} expr={exprOn} onChange={(v, mode) => setScale(axis, v, mode)} />
              ))}
            </>
          ) : prop.keys.map((key) => (
            <Scrub key={key} value={valueAt(clip, key, lt)} units={units(key, frame, prop)} disabled={clip.locked || exprOn} expr={exprOn} onChange={(v, mode) => setValue(key, v, mode)} />
          ))}
        </span>
        <span className="ae-kfnav">
          {animated && (
            <>
              <button type="button" disabled={prev == null} onClick={() => ctx.seekComp(clip.start + prev)} aria-label={`${prop.label}: previous keyframe`} title="Previous keyframe"><ChevronLeft className="w-3 h-3" /></button>
              <button type="button" aria-label={`${prop.label}: ${onKey ? 'remove' : 'add'} keyframe`} aria-pressed={onKey} disabled={clip.locked} onClick={() => commitComp(path, (cd) => toggleKeyAt(cd, clip.id, prop.keys, lt))} title={onKey ? 'Remove the keyframe here' : 'Add a keyframe here'}>
                <Diamond className="w-3 h-3" />
              </button>
              <button type="button" disabled={next == null} onClick={() => ctx.seekComp(clip.start + next)} aria-label={`${prop.label}: next keyframe`} title="Next keyframe"><ChevronRight className="w-3 h-3" /></button>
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
              data-rove={frames[i]?.rove || undefined}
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

/** The expression of one property, edited in place under it (as in After Effects). */
export function ExprRow({ clip, prop, depth, ctx }) {
  const { path, outlineW, comp } = ctx;
  const expr = clip.expr?.[prop.id] || { code: '' };
  const [draft, setDraft] = useState(expr.code);
  const ta = useRef(null);
  const names = useMemo(() => exprNames(clip, comp, S().doc), [clip, comp]);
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
        <span className="ae-prop-indent" data-leaf style={indent(depth)} />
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
        <ExprEditor inputRef={ta} value={draft} rows={lines} names={names} label={`Expression for ${prop.label}`}
          onChange={setDraft} onSave={() => save(draft)} onCancel={() => setDraft(expr.code)} />
      </div>
    </div>
  );
}

/** A mask's mode, inverted switch and "edit in the viewer" toggle, on its title row. */
function MaskControls({ clip, mask, ctx }) {
  const active = useStudio((s) => s.activeMask?.clipId === clip.id && s.activeMask?.maskId === mask.id);
  const edges = useStudio((s) => active && !!s.activeMask?.soft);
  const softened = [mask.points, ...(clip.keyframes?.[`mask.${mask.id}.path`] || []).map((f) => f.v)].some(hasSoftPoints);
  const set = (changes) => commitComp(ctx.path, (cd) => setMaskField(cd, clip.id, mask.id, changes));
  return (
    <>
      <button type="button" className="ae-pick" onClick={(e) => openMenu(e, MASK_MODES.map(([v, l]) => ({ label: `${mask.mode === v ? '✓  ' : '    '}${l}`, onClick: () => set({ mode: v }) })))} title="Mask mode">
        {MASK_MODES.find(([v]) => v === mask.mode)?.[1] || 'Add'}
      </button>
      <label className="ae-check" title="Inverted: keep what is outside the mask">
        <input type="checkbox" checked={!!mask.inverted} onChange={(e) => set({ inverted: e.target.checked })} />Inverted
      </label>
      <button type="button" className="ae-pick" aria-pressed={active} onClick={() => {
        // the viewer shows a mask's points only for the selected layer
        if (!active) S().select([clip.id]);
        S().setActiveMask(active ? null : { clipId: clip.id, maskId: mask.id });
      }} title="Drag the mask points in the viewer">
        {active ? 'Editing' : 'Edit'}
      </button>
      <button type="button" className="ae-pick" onClick={(e) => {
        const animated = clip.keyframes?.[`mask.${mask.id}.path`]?.length > 1;
        openMenu(e, [
          { label: `${edges ? '✓  ' : '    '}Soften each point on its own`, onClick: () => {
            S().select([clip.id]);
            S().setActiveMask({ clipId: clip.id, maskId: mask.id, soft: !edges });
          } },
          { label: 'Same edge everywhere', disabled: !softened, onClick: () => commitComp(ctx.path, (cd) => {
            const c = cd.clips.find((x) => x.id === clip.id), m = c.masks.find((x) => x.id === mask.id);
            for (const list of [m.points, ...(c.keyframes?.[`mask.${mask.id}.path`] || []).map((f) => f.v)]) for (const p of list) delete p.f;
          }) },
          '-',
          { label: `${mask.smart ? '✓  ' : '    '}Smart path between keyframes`, disabled: !animated && !mask.smart, title: 'Turns and grows the outline as one thing, and matches outlines with different numbers of points', onClick: () => set({ smart: mask.smart ? undefined : true }) },
        ]);
      }} title="Soft edge per point, smart path between keyframes">
        {softened || mask.smart ? 'More ·' : 'More'}
      </button>
    </>
  );
}
