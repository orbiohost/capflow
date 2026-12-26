'use client';

import { useEffect, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../store';
import { SHAPE_OPERATORS } from '../../model';
import { openEffectControls } from '../../actions';
import { SHAPES, SOCIAL, STICKER_ANIMS } from '../../engine/catalog';
import { fillPlaceholder, isAudioSlot } from '../../templates';
import { useT } from '../../i18n';
import { CAPTIONS_ID } from '../../captions';
import { StylePanel } from '@/features/captions/editor/components/style-panel/StylePanel';
import { PaintButton } from '../../ui-kit/paint';
import { GRADIENT_TYPES, isGradient } from '../../engine/paint';
import { Dropdown, Select, Slider, Tabs } from '../ui';
import { AudioTab } from './AudioTab';
import { ColorTab } from './ColorTab';
import { upd, useLocal } from './common';
import { TextAnimTab, TextStyleTab } from './TextInspector';
import { VideoBasicTab, VideoSpeedTab } from './VideoInspector';
import { ProjectSettings } from './ProjectInspector';
import { MotionTab } from './MotionInspector';
import { MovesCard } from './MovesCard';
import { EffectControls } from './EffectControls';
import { EssentialControls } from '../../advanced/EssentialControls';
import { PRESET_INFO } from '../../shell/layouts';
import { findClip, holderOf } from '../../scope';
import { paintShape, strokeOf } from '../../drawing';
import { morphShape, morphTarget, setShapeOp } from '@framity/shared/studio/layers';
import { outlineOf } from '@framity/shared/studio/morph';
import { commitComp } from '../../advanced/comp';
import { SHAPE_OP_PROPS } from '../../advanced/layerProps';
import { AddableCards, Card, KRow, SwitchRow } from './controls';
import { LayoutCard } from './LayoutCard';
import { ShapeContents } from './ShapeContents';
import { hasItems } from '@framity/shared/studio/shapeItems';


/**
 * The inspector's tabs for a clip ([id, label]), first one shown first. Effects, keyframes and
 * masks are in Effect Controls ('controls': shown here only when asked for).
 */
export const inspectorTabs = (clip) => tabsFor(clip, useStudio.getState().prefs.editorMode === 'advanced');

function tabsFor(clip, advanced) {
  const tabs = baseTabs(clip);
  // a pre-comp with something to customize: its Customize tab, right after Color. In Advanced mode
  // every pre-comp has it: that is where its controls are made (Assign)
  if (clip.kind === 'compound' && clip.nested && (advanced || clip.nested.essentials?.length)) {
    const at = tabs.findIndex(([id]) => id === 'color');
    tabs.splice(at < 0 ? tabs.length : at + 1, 0, ['ess', 'Customize']);
  }
  return tabs;
}

function baseTabs(clip) {
  const k = clip.kind, move = ['anim', 'Animate'];
  if (k === 'audio') return [['audio', 'Audio'], ['speed', 'Speed']];
  if (k === 'null' || k === 'camera' || k === 'light' || k === 'model') return [['video', 'Transform']];
  if (k === 'adjustment') return [['color', 'Colour'], ['adjust', 'Layer']];
  if (k === 'text') return [['text', 'Text'], ['textanim', 'Animate'], ['video', 'Transform']];
  if (k === 'motion') return [['motion', 'Motion'], move, ['video', 'Transform']];
  if (k === 'sticker' || k === 'shape') return [['element', 'Element'], move, ['video', 'Transform']];
  const tabs = [['video', 'Video'], move, ['color', 'Colour']];
  if (['video', 'gif', 'compound', 'lottie'].includes(k)) tabs.splice(1, 0, ['speed', 'Speed']);
  if (k === 'video') tabs.splice(1, 0, ['audio', 'Audio']);
  return tabs;
}

export function Inspector() {
  const captionsSelected = useStudio((s) => s.selection[s.selection.length - 1] === CAPTIONS_ID);
  if (captionsSelected) return <CaptionInspector />;
  return <ClipOrProjectInspector />;
}

/** Caption templates, style and grouping: the caption editor's own panel. */
function CaptionInspector() {
  return (
    <div className="flex flex-col h-full min-h-0" data-tour="inspector">
      <div className="st-head st-insp-head">
        <span className="flex-1">Properties · captions</span>
        <button type="button" className="st-btn ghost sm" onClick={() => useStudio.getState().select([])}>Close</button>
      </div>
      <CaptionGradient />
      <div className="flex-1 min-h-0 studio-caption-style">
        <StylePanel className="h-full" />
      </div>
    </div>
  );
}

/** A gradient through the caption words (studio only: the captions app renders plain colours). */
function CaptionGradient() {
  const value = useStudio((s) => s.doc.captions?.textGradient);
  const on = isGradient(value);
  const set = (v) => useStudio.getState().commit((d) => {
    if (!d.captions) return;
    if (isGradient(v)) d.captions.textGradient = v;
    else delete d.captions.textGradient;
  }, 'captions.textGradient');
  return (
    <div className="st-row px-3 py-2" style={{ borderBottom: '1px solid var(--s-line)' }}>
      <span className="st-name" title="Words that aren't highlighted use this gradient instead of the text colour">Text gradient</span>
      <PaintButton value={on ? value : 'transparent'} onChange={set} label="Text gradient" width={56} height={20} />
      <span className="st-label truncate">{on ? `${GRADIENT_TYPES.find(([t]) => t === value.type)?.[1] || 'Linear'} gradient` : 'None (text colour)'}</span>
    </div>
  );
}

// the last tab request that was followed: one is followed once, not again when Properties is reopened
let followed = null;

function ClipOrProjectInspector() {
  const t = useT();
  const clip = useStudio((s) => findClip(s.doc, s.selection[s.selection.length - 1]) || null);
  const count = useStudio((s) => s.selection.length);
  const [tab, setTab] = useState('video');
  // a reel template's empty sound slot: nothing to transform, only a sound to choose
  const slot = useStudio((s) => isAudioSlot(s.doc, clip));
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const tabs = !clip ? [] : slot ? [['slot', 'Sound']] : tabsFor(clip, advanced);
  // the tab this workspace is for (Color workspace -> Color), on computers
  const wanted = useStudio((s) => {
    const mode = s.prefs.editorMode === 'advanced' ? 'advanced' : 'basic';
    return s.dockActive ? PRESET_INFO[mode][s.prefs.dock?.[mode]?.name]?.tab : undefined;
  });
  // a different kind of clip opens on that tab, or on its main one (text -> Text, audio -> Audio...)
  const kind = clip?.kind;
  useEffect(() => {
    if (!kind) return;
    const own = baseTabs({ kind });
    setTab((own.find(([id]) => id === wanted) || own[0])[0]);
  }, [kind, wanted]);
  // another panel asked for a tab (Speed from the menu, Effect Controls on phones...)
  const tabReq = useStudio((s) => s.inspectorTabReq);
  const [prevTab, setPrevTab] = useState(null);
  useEffect(() => {
    if (!tabReq || tabReq === followed) return;
    followed = tabReq;
    setTab((cur) => {
      if (tabReq.tab === 'controls' && cur !== 'controls') setPrevTab(cur);
      return tabReq.tab;
    });
  }, [tabReq]);
  // Effect Controls inside the Inspector (no Effect Controls panel on screen): it has a back button
  if (clip && !slot && tab === 'controls') {
    return (
      <div className="flex flex-col h-full min-h-0" data-tour="inspector">
        <EffectControls key={clip.id} clip={clip} onBack={() => setTab(prevTab && prevTab !== 'controls' ? prevTab : tabs[0][0])} />
      </div>
    );
  }
  const active = tabs.some(([id]) => id === tab) ? tab : tabs[0]?.[0];

  return (
    <div className="flex flex-col h-full min-h-0" data-tour="inspector">
      {/* phones hide this title: the sheet / side panel above already says "Edit" */}
      <div className="st-head st-insp-head">
        <span className="flex-1 truncate">{clip ? `${t('Properties')} · ${clip.kind}${count > 1 ? ` (+${count - 1})` : ''}` : t('Project settings')}</span>
        {clip && !slot && (
          <button type="button" className="st-btn ghost sm" onClick={() => openEffectControls(clip.id)} title={t('Effects, keyframes and masks')}>
            <SlidersHorizontal className="w-3.5 h-3.5" />{t('Effect Controls')}
          </button>
        )}
      </div>
      {clip && <Tabs tabs={tabs.map(([id, l]) => [id, id === 'ess' ? <>{t(l)}{clip.nested.essentials?.length > 0 && <span className="st-tab-badge">{clip.nested.essentials.length}</span>}</> : t(l)])} value={active} onChange={setTab} />}
      <div className="flex-1 min-h-0 st-scroll">{clip ? <ClipInspector key={clip.id} clip={clip} tab={active} /> : <ProjectSettings />}</div>
    </div>
  );
}

function ClipInspector({ clip, tab }) {
  const local = useLocal(clip);
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  switch (tab) {
    case 'slot': return <SoundSlotTab clip={clip} />;
    case 'video': return <VideoBasicTab clip={clip} local={local} />;
    case 'speed': return <VideoSpeedTab clip={clip} />;
    case 'color': return <ColorTab clip={clip} local={local} />;
    case 'audio': return <AudioTab clip={clip} local={local} />;
    case 'text': return <TextStyleTab clip={clip} />;
    case 'anim': return <div className="st-cards"><MovesCard clip={clip} /></div>;
    case 'textanim': return <TextAnimTab clip={clip} />;
    case 'element': return <ElementTab clip={clip} />;
    case 'motion': return <MotionTab clip={clip} />;
    case 'controls': return <EffectControls clip={clip} />;
    case 'ess': return <EssentialControls clip={clip} advanced={advanced} />;
    case 'adjust': return <div className="st-cards"><Card defaultOpen title="Adjustment layer" info="Grades and effects on this layer apply to every track below it. Draw a mask on it (Advanced mode) to change only that part; the mask moves with the layer."><KRow clip={clip} k="opacity" label="Opacity" min={0} max={100} scale={100} suffix="%" local={local} /></Card></div>;
    default: return null;
  }
}

// ---- sound slot (the Audio tab: AudioTab.jsx) -------------------------------------------------

/** An empty sound slot (reel templates): pick the sound, or a video whose sound is wanted. */
function SoundSlotTab({ clip }) {
  const media = useStudio((s) => s.doc.media);
  const options = media.filter((m) => m.type === 'audio' || m.type === 'video').map((m) => [m.id, m.name]);
  return (
    <div className="st-cards"><Card defaultOpen title="Sound slot" info="The template's cuts are timed to a typical beat of this trend. Drop a sound from the Media panel onto the slot in the timeline, or pick one here: a video's sound works too.">
      {options.length ? (
        <Select value="" onChange={(id) => {
          const m = media.find((x) => x.id === id);
          if (m) useStudio.getState().commit((d) => fillPlaceholder(d, clip.id, m));
        }} options={[['', 'Choose a sound…'], ...options]} />
      ) : (
        <p className="st-label">Import a sound (or a saved reel) in the Media panel first.</p>
      )}
    </Card></div>
  );
}

// ---- text ----------------------------------------------------------------------------------

/** A labelled fill: solid colour, gradient (linear, radial, angular, diamond) or none. */
function PaintRow({ label, value, onChange, allowNone = true }) {
  const none = !value || value === 'transparent';
  return (
    <div className="st-row">
      <span className="st-name">{label}</span>
      <PaintButton value={value} onChange={onChange} label={label} allowNone={allowNone} width={56} height={22} />
      <span className="st-label truncate">{none ? 'None' : isGradient(value) ? `${GRADIENT_TYPES.find(([t]) => t === value.type)?.[1] || 'Linear'} gradient` : value}</span>
    </div>
  );
}

// slider ranges of the shape operators' settings, in shown units
const OP_RANGE = {
  roRadius: [0, 400], zzSize: [0, 150], zzRidges: [1, 30], zzSmooth: [0, 1], puAmount: [-100, 100], twAngle: [-360, 360], wiSize: [0, 150], wiDetail: [0.2, 12, 0.1], wiSpeed: [0, 15, 0.1], ofAmount: [-150, 150],
  daLength: [0, 200], daGap: [0, 200], daOffset: [-400, 400], taStart: [0, 100], taEnd: [0, 100], trimStart: [0, 100], trimEnd: [0, 100], trimOffset: [-100, 100],
  repCopies: [1, 40], repX: [-600, 600], repY: [-600, 600], repRot: [-180, 180], repScale: [10, 200], waAmount: [0, 100], waLength: [4, 400], waPhase: [-360, 360], repOpacity: [0, 100],
};
const OP_PERCENT = /^(puAmount|ta(Start|End)|waAmount|trim\w+|rep(Scale|Opacity))$/;

/** The shape modifiers in use (zig zag, twist, dashes…) and a button for the others: the same ones as in the Advanced timeline's Add menu. */
function ShapeOperators({ clip }) {
  const local = useLocal(clip);
  const turn = (id, on) => useStudio.getState().commit((d) => setShapeOp(d, clip.id, id, on));
  return (
      <AddableCards key={clip.id} label="Add modifier" title="Zig zag, twist, dashes, repeater…" items={SHAPE_OPERATORS.map((o) => ({ id: o.id, label: o.label, used: !!clip.shape[o.id], add: () => turn(o.id, true), card: (
        <Card title={o.label} enabled={!!clip.shape[o.id]} onToggle={(on) => turn(o.id, on)}>
          {SHAPE_OP_PROPS[o.id].flatMap((p) => p.keys).map((k) => {
            const key = k.slice(6);
            const [min, max, step] = OP_RANGE[key];
            const label = { repX: 'Offset X', repY: 'Offset Y' }[key] || SHAPE_OP_PROPS[o.id].find((p) => p.keys.includes(k)).label.split(' · ')[1].split(' (')[0];
            return <KRow key={k} clip={clip} k={k} label={label} min={min} max={max} step={step} scale={OP_PERCENT.test(key) ? 100 : 1} suffix={OP_PERCENT.test(key) ? '%' : /Angle|Rot|Phase/.test(key) ? '°' : undefined} local={local} />;
          })}
        </Card>
      ) }))} />
  );
}

/** Turn the shape into another one from the playhead on (keyframes on its path, size and fill). */
function MorphCard({ clip }) {
  const local = useLocal(clip);
  const doc = useStudio((s) => s.doc);
  const [seconds, setSeconds] = useState(0.8);
  const frames = clip.keyframes?.['shape.path'];
  const { path, clips } = holderOf(doc, clip.id);
  const others = clips.filter((c) => c.kind === 'shape' && c.id !== clip.id);
  const into = (v) => {
    if (!v) return;
    const other = others.find((c) => c.id === v);
    const target = other ? morphTarget(other) : { outlines: outlineOf({ ...clip.shape, type: v }) };
    commitComp(path, (cd) => morphShape(cd, clip.id, target, { at: local, duration: seconds, ease: 'easeInOut' }));
  };
  return (
    <Card title="Morph" summary={frames?.length ? `${frames.length} keyframes` : null}
      info="Changes this shape into another one, starting at the playhead. Morphing into a layer also takes its size and colour; hide that layer afterwards. Shape its speed in the Curve window, or drag the points on the preview at any moment.">
      <Dropdown className="!h-9" value="" placeholder="Morph into…" ariaLabel="Morph into"
        options={[...SHAPES, ...others.map((c) => [c.id, `Layer: ${c.name || c.shape?.type}`])]} onChange={into} />
      <Slider label="Seconds" value={seconds} min={0.1} max={5} step={0.1} onChange={setSeconds} />
      {frames?.length > 0 && (
        <button type="button" className="st-btn sm" onClick={() => commitComp(path, (cd) => {
          const c = cd.clips.find((x) => x.id === clip.id);
          for (const k of ['shape.path', 'shape.w', 'shape.h', 'shape.fill']) delete c.keyframes[k];
        })}>Remove the morph</button>
      )}
    </Card>
  );
}

function ElementTab({ clip }) {
  if (clip.kind === 'shape') {
    const sh = clip.shape;
    const set = (k, v) => upd(clip, (c) => (c.shape[k] = v), `shape.${k}`);
    const isPath = sh.type === 'path';
    const own = hasItems(sh);
    const isDrawing = own || sh.type === 'vector'; // made from SVG: a custom shape or icon with several parts
    const recolour = (key) => (v) => upd(clip, (c) => {
      paintShape(c.shape, { [key]: v });
      if (key === 'stroke' && !strokeOf(c.shape)) c.shape.strokeWidth = 4;
    }, `shape.${key}`);
    const ownColour = (key) => (sh.parts || []).find((p) => p[key] && p[key] !== 'transparent')?.[key];
    return (
      <div className="st-cards"><Card id="element.shape" defaultOpen title={isPath || isDrawing ? 'Custom shape' : 'Shape'}>
        {isPath ? (
          <SwitchRow label="Closed shape" checked={sh.closed !== false} info="On the preview: drag points to move them, drag the white dots to bend, double-click a point for corner / curve, right-click to remove it."
            onChange={(v) => upd(clip, (c) => {
              c.shape.closed = v;
              // an open path is a line: make sure it shows
              if (!v && !c.shape.strokeWidth) c.shape.strokeWidth = 6;
            })} />
        ) : isDrawing ? null : (
          <Select label="Shape" value={sh.type} onChange={(v) => set('type', v)} options={SHAPES} />
        )}
        {!own && (!isPath || sh.closed !== false) && (
          <PaintRow label="Fill" value={ownColour('fill') || sh.fill} onChange={recolour('fill')} />
        )}
        {/* picking an outline colour shows the outline */}
        {!own && <PaintRow label="Outline" value={ownColour('stroke') || sh.stroke || '#ffffff'} allowNone={false} onChange={recolour('stroke')} />}
        {!own && <Slider label="Outline width" value={strokeOf(sh)} min={0} max={40} step={1} onChange={(v) => upd(clip, (c) => paintShape(c.shape, { strokeWidth: v }), 'shape.strokeWidth')} />}
        <Slider label="Width" value={sh.w || 300} min={10} max={2400} step={1} onChange={(v) => set('w', v)} />
        <Slider label="Height" value={sh.h || 300} min={4} max={2400} step={1} onChange={(v) => set('h', v)} />
        {/* (projects made before Animate had it; new ones use that tab) */}
        {sh.anim && sh.anim !== 'none' && <Select label="Animation" value={sh.anim || 'none'} onChange={(v) => set('anim', v)} options={STICKER_ANIMS} />}
        </Card>
        <LayoutCard clip={clip} />
        <MorphCard key={clip.id} clip={clip} />
        <ShapeContents key={`c${clip.id}`} clip={clip} />
        {!own && <ShapeOperators clip={clip} />}
      </div>
    );
  }
  const st = clip.sticker || {};
  const set = (k, v) => upd(clip, (c) => (c.sticker[k] = v), `st.${k}`);
  return (
    <div className="st-cards"><Card id="element.sticker" defaultOpen title={st.type === 'social' ? 'Social element' : 'Sticker'}>
      {st.type === 'social' ? (
        <Select label="Element" value={st.value} onChange={(v) => set('value', v)} options={SOCIAL} />
      ) : (
        <>
          <div className="st-row"><span className="st-name">Emoji</span><input className="st-input" value={st.value} onChange={(e) => set('value', e.target.value)} /></div>
          <Slider label="Size" value={st.size || 220} min={20} max={900} step={1} onChange={(v) => set('size', v)} />
          {st.anim && st.anim !== 'none' && <Select label="Animation" value={st.anim || 'none'} onChange={(v) => set('anim', v)} options={STICKER_ANIMS} />}
        </>
      )}
    </Card></div>
  );
}

// ---- keyframes: components/inspector/keyframes ------------------------------------------------
