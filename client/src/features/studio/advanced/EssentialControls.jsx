'use client';

/*
 * A pre-comp's controls (its Essential Graphics and media hooks), for one use of it: the Basic
 * inspector's Customize tab and the list in Templates. Values belong to this
 * use (clip.essentialValues); with `advanced`, hooks can also be made, renamed and removed here.
 *
 * Media hooks get a card: what plays now, Replace (or drop media or a pre-comp on it), how it fits
 * and what happens when the new video is shorter. A hook can sit on a video, image, solid (a
 * stand-in box) or pre-comp layer, and be filled with media or a pre-comp of the project.
 */
import { useState } from 'react';
import { shownName } from '../spelling';
import { ArrowUpFromLine, Crosshair, Film, Image as ImageIcon, Layers, ListChecks, MoreHorizontal, Palette, Plus, Replace, RotateCcw, RotateCw, Settings2, SlidersHorizontal, SquareCheck, Type, Unlink } from 'lucide-react';
import { useOpenStudio as useStudio } from '../store';
import { frameSize } from '../model';
import { CONTROL_KINDS, MEDIA_TIMINGS, essentialDefault, essentialsOf, makeControl, resolveEssential } from './essentials';
import { addPass, assignTargets, createHook, hookFor, hookTargets, innerControls, joinFit, removeHook, splitFit, targetLabel } from './hooks';
import { Scrub, propsFor, units } from './layerProps';
import { pickMedia } from '../components/MediaPicker';
import { NumberBox, askText, openMenu } from '../components/ui';
import { Switch } from '../components/inspector/controls';
import { COMP_MIME, MEDIA_MIME } from '../components/timeline/shared';
import { compHookValue, mediaHookValue } from '@framity/shared/studio/hooks';
import { findClip } from '../scope';

const S = useStudio.getState;
const VISUAL = ['video', 'image', 'gif'];
const KIND_LABEL = { image: 'Image', gif: 'GIF', color: 'Solid', compound: 'Pre-comp', placeholder: 'Placeholder' };
const hookLabel = (layer) => layer.name || KIND_LABEL[layer.kind] || (layer.kind === 'shape' ? 'Rectangle' : 'Video');
// what the assigner can make of a layer: [item label, icon, hint, group label]
const ASSIGN = {
  media: ['Replace (media slot)', ImageIcon, 'Swap it for an image, video or pre-comp', 'Media slots (solids, rectangles, footage)'],
  text: ['Text', Type, 'Edit its words', 'Texts'],
  color: ['Colour', Palette, 'Change its colour', 'Colours'],
};

/**
 * Whether filling the hook on `layerId` (inside the comp `ownId`) with the pre-comp `id` would put a
 * composition inside itself: `id` holds that comp, or a comp holding the hooked layer.
 */
function wouldLoop(doc, id, ownId, layerId) {
  if (id === ownId) return true;
  const seen = new Set();
  const walk = (clips, depth) => depth < 12 && (clips || []).some((c) => {
    if (c.id === layerId || (ownId && c.compId === ownId)) return true;
    if (!c.nested || seen.has(c.nested)) return false;
    seen.add(c.nested);
    return walk(c.nested.clips, depth + 1);
  });
  return walk((doc.comps || []).find((x) => x.id === id)?.nested?.clips, 0);
}

const setValue = (clipId, id, v, coalesce) =>
  S().commit((d) => {
    const c = findClip(d, clipId);
    if (c) c.essentialValues = { ...(c.essentialValues || {}), [id]: v };
  }, coalesce);

const resetValue = (clipId, id) =>
  S().commit((d) => {
    const c = findClip(d, clipId);
    if (!c?.essentialValues) return;
    const { [id]: _, ...rest } = c.essentialValues;
    c.essentialValues = rest;
  });

/** The value a media hook stores for a media entry of the project (keeping how it sat). */
const mediaValue = (m, prev) => mediaHookValue(m, prev);

/** Edit the comp this use plays (its essentials list), in one undo step. */
const editComp = (clipId, fn) =>
  S().commit((d) => {
    const c = findClip(d, clipId);
    if (c?.nested) fn(c.nested, c);
  });

export function EssentialControls({ clip, advanced = false }) {
  const doc = useStudio((s) => s.doc);
  const list = essentialsOf(clip);
  const values = clip.essentialValues || {};

  // the assigner: every slot, text and colour inside, at any depth, made editable from here
  const assign = (ev) => {
    const targets = assignTargets(clip.nested);
    if (!targets.length) return openMenu(ev, [{ label: 'Nothing inside to assign: add a solid, a rectangle, an image or a text first', disabled: true }]);
    const make = (t, type) => {
      const label = type === 'media' ? hookLabel(t.layer) : `${t.layer.name || (t.layer.kind === 'text' ? 'Text' : KIND_LABEL[t.layer.kind] || 'Layer')}${type === 'color' ? ' colour' : ''}`;
      editComp(clip.id, (n) => createHook(n, t.trail, t.layer.id, { type, label }));
      S().notify(`“${targetLabel(t)}” is now editable here${advanced ? ' and in Basic mode' : ''}`);
    };
    const item = (t, type) => {
      const has = !!hookFor(clip.nested, t.trail, t.layer.id, type);
      return { label: `${has ? '✓  ' : ''}${ASSIGN[type][0]}`, icon: ASSIGN[type][1], hint: has ? 'Already here' : ASSIGN[type][2], disabled: has, onClick: () => make(t, type) };
    };
    const group = (type) => targets.filter((t) => t.types.includes(type));
    openMenu(ev, [
      { heading: 'Make editable from this pre-comp' },
      ...['media', 'text', 'color'].filter((type) => group(type).length).map((type) => ({
        label: ASSIGN[type][3],
        icon: ASSIGN[type][1],
        items: group(type).map((t) => ({ ...item(t, type), label: `${hookFor(clip.nested, t.trail, t.layer.id, type) ? '✓  ' : ''}${targetLabel(t)}`, hint: KIND_LABEL[t.layer.kind] || (t.layer.kind === 'shape' ? 'Rectangle' : t.layer.kind) })),
      })),
    ]);
  };
  const hookAll = () => {
    // footage and stand-in solids; pre-comp layers are hooked one by one (their insides are listed too)
    const targets = hookTargets(clip.nested).filter((t) => t.layer.kind !== 'compound' && !hookFor(clip.nested, t.trail, t.layer.id));
    if (!targets.length) return S().notify('Every slot inside is replaceable already');
    editComp(clip.id, (n) => targets.forEach((t) => createHook(n, t.trail, t.layer.id, { label: hookLabel(t.layer) })));
    S().notify(`${targets.length} slot${targets.length === 1 ? '' : 's'} can be replaced now`);
  };

  const addControl = (ev) =>
    openMenu(ev, [
      { heading: 'Add a control (read inside with hook("Name"))' },
      ...CONTROL_KINDS.map(([kind, name, about]) => [kind, shownName(name), about]).map(([kind, label, about]) => ({
        label,
        hint: about,
        icon: CONTROL_ICONS[kind],
        onClick: async () => {
          const taken = new Set(list.map((x) => x.label.toLowerCase()));
          let base = label, n = 2;
          while (taken.has(base.toLowerCase())) base = `${label} ${n++}`;
          const name = await askText({
            title: `New ${label.toLowerCase()} control`, label: 'Name (expressions inside read it with hook("Name"))', value: base, confirmLabel: 'Add',
            validate: (v) => (taken.has(v.trim().toLowerCase()) ? 'Another control has that name' : null),
          });
          if (!name) return;
          editComp(clip.id, (nn) => (nn.essentials ||= []).push(makeControl(kind, name.trim())));
          copyText(`hook("${name.trim()}")`);
          S().notify(`Added “${name.trim()}”. Copied hook("${name.trim()}"): paste it into an expression inside the pre-comp`);
        },
      })),
      '-',
      { label: 'Pass up a control', hint: 'Show one of a nested pre-comp’s controls here', icon: ArrowUpFromLine, items: (() => {
        const inner = innerControls(clip.nested);
        return inner.length ? inner.map((x) => ({ label: x.label, onClick: () => editComp(clip.id, (nn) => addPass(nn, nn.clips.find((c) => c.id === x.comp.id), x.entry.id, x.entry.label)) })) : [{ label: 'Nothing inside to pass up', disabled: true }];
      })() },
    ]);

  const rowMenu = (ev, e) =>
    openMenu(ev, [
      { label: 'Rename…', onClick: async () => {
        const name = await askText({ title: 'Rename control', label: 'Name shown in Customize', value: e.label });
        if (name) editComp(clip.id, (n) => (n.essentials.find((x) => x.id === e.id).label = name));
      } },
      e.type === 'control' && { label: `Copy hook("${e.label}")`, onClick: () => (copyText(`hook("${e.label}")`), S().notify('Copied: paste it into an expression inside the pre-comp')) },
      e.type === 'control' && e.control?.kind === 'slider' && { label: 'Range…', onClick: async () => {
        const txt = await askText({ title: `Range of “${e.label}”`, label: 'Lowest, highest, step', value: `${e.control.min ?? 0}, ${e.control.max ?? 100}, ${e.control.step ?? 1}` });
        const [lo, hi, st] = String(txt || '').split(',').map((x) => parseFloat(x));
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi <= lo) return;
        editComp(clip.id, (n) => Object.assign(n.essentials.find((x) => x.id === e.id).control, { min: lo, max: hi, step: Number.isFinite(st) && st > 0 ? st : 1 }));
      } },
      e.type === 'control' && e.control?.kind === 'dropdown' && { label: 'Options…', onClick: async () => {
        const txt = await askText({ title: `Options of “${e.label}”`, label: 'Separated by commas', value: (e.control.options || []).join(', ') });
        const options = String(txt || '').split(',').map((x) => x.trim()).filter(Boolean);
        if (options.length) editComp(clip.id, (n) => (n.essentials.find((x) => x.id === e.id).control.options = options));
      } },
      '-',
      { label: 'Remove this control', danger: true, onClick: () => editComp(clip.id, (n, c) => {
        removeHook(n, e.id);
        if (c.essentialValues?.[e.id] !== undefined) {
          const { [e.id]: _, ...rest } = c.essentialValues;
          c.essentialValues = rest;
        }
      }) },
    ]);

  // what a control's card or row needs
  const of = (e) => {
    const overridden = e.id in values;
    return { clip, e, doc, advanced, overridden, r: resolveEssential(clip.nested, e), v: overridden ? values[e.id] : essentialDefault(clip.nested, e), onMenu: rowMenu };
  };

  return (
    <div className="ae-ec st-cards">
      {advanced && (
        <div className="hk-head">
          <span className="hk-head-title">Customize</span>
          <span className="flex-1" />
          <button type="button" className="st-btn sm" onClick={assign} title="Make a slot (solid, rectangle, image, video, pre-comp), a text or a colour inside this pre-comp, at any depth, editable from here"><Plus className="w-3.5 h-3.5" />Assign</button>
          <button type="button" className="st-btn sm" onClick={addControl} title="A slider, checkbox, colour… that expressions inside read with hook(&quot;Name&quot;)"><SlidersHorizontal className="w-3.5 h-3.5" />Control</button>
          <button type="button" className="ec-icon" onClick={(e) => openMenu(e, [{ label: 'Make every slot inside replaceable', hint: 'Videos, images, solids and rectangles', onClick: hookAll }])} aria-label="More hook options" title="More"><MoreHorizontal className="w-4 h-4" /></button>
        </div>
      )}
      {!list.length && (
        <div className="ae-ec-empty">
          {advanced
            ? 'Nothing to customize yet. Use Assign to make a solid, rectangle, image, text or colour inside (at any depth) editable here.'
            : 'This pre-comp has nothing to customize yet. In Advanced mode, select it and use Assign in Properties > Customize.'}
        </div>
      )}
      {list.filter((e) => isMedia(clip, e)).map((e) => <MediaHookCard key={e.id} {...of(e)} />)}
      {list.some((e) => !isMedia(clip, e)) && (
        <div className="st-card pad">{list.filter((e) => !isMedia(clip, e)).map((e) => <ControlRow key={e.id} {...of(e)} />)}</div>
      )}
    </div>
  );
}

const isMedia = (clip, e) => resolveEssential(clip.nested, e)?.entry.type === 'media';

function ControlRow({ clip, e, r, v, overridden, doc, advanced, onMenu }) {
  const type = r?.entry.type;
  const coalesce = `ess.${clip.id}.${e.id}`;
  const set = (x, c) => setValue(clip.id, e.id, x, c);
  let control;
  if (!r) control = <span className="ae-ec-note">Its layer was deleted</span>;
  else if (type === 'text') control = <textarea className="ae-ess-text" rows={Math.min(4, String(v ?? '').split('\n').length)} value={v ?? ''} onChange={(ev) => set(ev.target.value, coalesce)} aria-label={e.label} />;
  else if (type === 'color') control = <input type="color" className="ae-color" value={/^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff'} onChange={(ev) => set(ev.target.value, coalesce)} aria-label={e.label} />;
  else if (type === 'toggle') control = <span className="hk-switch"><Switch checked={!!v} onChange={(on) => set(on)} label={e.label} /></span>;
  else if (type === 'control') control = <CustomControl ctl={r.entry.control || {}} v={v} set={set} coalesce={coalesce} label={e.label} />;
  else {
    const { width: W, height: H } = frameSize(doc.settings);
    const layer = r.layer;
    const prop = propsFor(layer, null).find((p) => p.keys.includes(r.entry.key)) || {};
    const box = layer.box || { x: 0, y: 0, w: 1, h: 1 };
    const u = units(r.entry.key, { W, H, rx: (box.x + box.w / 2) * W, ry: (box.y + box.h / 2) * H, fps: doc.settings.fps || 30 }, prop);
    control = <Scrub value={Number(v) || 0} units={u} onChange={(x) => set(x, coalesce)} />;
  }
  return (
    <div className="st-row ae-ec-row" style={type === 'text' ? { alignItems: 'flex-start' } : undefined}>
      <span className="st-name" title={r?.path.length ? `${e.label} (in ${r.path.join(' › ')})` : e.label}>{e.label}</span>
      <span className="ae-ec-values">{control}</span>
      {overridden && <button type="button" className="ae-sw" title="Back to the template's value" onClick={() => resetValue(clip.id, e.id)}><RotateCcw className="w-3 h-3" /></button>}
      {advanced && <button type="button" className="ae-sw" title="Rename or remove" aria-label={`${e.label}: more`} onClick={(ev) => onMenu(ev, e)}><MoreHorizontal className="w-3 h-3" /></button>}
    </div>
  );
}

const HOWS = [['cover', 'Fill', 'Fills the slot, cropping what sticks out'], ['contain', 'Fit', 'All of it shows inside the slot'], ['stretch', 'Stretch', 'Exactly the slot, stretched if needed']];
const AREAS = [['slot', 'Slot', 'The placeholder’s own rectangle'], ['frame', 'Whole frame', 'The whole composition']];
const pct = { to: (x) => x * 100, from: (d) => d / 100 };

function MediaHookCard({ clip, e, r, v, overridden, doc, advanced, onMenu }) {
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState(false);
  if (!r) {
    return (
      <div className="st-card hk-card" data-broken>
        <div className="hk-main"><Unlink className="w-4 h-4 opacity-60" /><span className="hk-label">{e.label}</span><span className="ae-ec-note">Its layer was deleted</span></div>
        {advanced && <button type="button" className="ae-sw" onClick={(ev) => onMenu(ev, e)} aria-label="More"><MoreHorizontal className="w-3 h-3" /></button>}
      </div>
    );
  }
  const media = doc.media.find((m) => m.id === v?.mediaId) || null;
  const comp = v?.compId ? (doc.comps || []).find((x) => x.id === v.compId) || null : null;
  const { how, area } = splitFit(v?.fit || r.entry.fit || 'keep');
  const timing = v?.timing || r.entry.timing || 'trim';
  const adjust = { x: 0, y: 0, zoom: 1, ...(v?.adjust || {}) };
  const adjusted = adjust.x !== 0 || adjust.y !== 0 || adjust.zoom !== 1;
  const isVideo = !!comp || (media?.type || r.layer.kind) === 'video';
  const Icon = comp || (!media && r.layer.kind === 'compound') ? Layers : media?.type === 'image' ? ImageIcon : Film;
  const accept = (m) => VISUAL.includes(m.type);
  const prev = overridden ? v : null;
  const replaceWith = (m) => setValue(clip.id, e.id, mediaValue(m, prev));
  // pre-comps it can be filled with: not the one it shows, none that would hold itself
  const comps = (doc.comps || []).filter((x) => x.id !== v?.compId && !wouldLoop(doc, x.id, clip.compId, r.layer.id));
  const replaceWithComp = (id) => setValue(clip.id, e.id, compHookValue(id, prev));
  const pickFile = async () => {
    const m = await pickMedia({ title: `Replace “${e.label}”`, subtitle: 'It fills this slot inside the pre-comp, with its effects and animation.', accept: (x) => accept(x) && x.id !== v?.mediaId });
    if (m) replaceWith(m);
  };
  const replace = (ev) => (comps.length ? openMenu(ev, [
    { label: 'Video or image…', icon: Film, onClick: pickFile },
    { label: 'Pre-comp', icon: Layers, items: comps.map((x) => ({ label: x.name, onClick: () => replaceWithComp(x.id) })) },
  ]) : pickFile());
  // an option set before anything replaces the layer is stored with the layer's own media
  const base = overridden ? v : media ? mediaValue(media) : r.layer.kind === 'compound' && r.layer.compId ? compHookValue(r.layer.compId) : null;
  const setOpt = (patch, coalesce) => base && setValue(clip.id, e.id, { ...base, ...patch }, coalesce);
  const setAdjust = (patch) => setOpt({ adjust: { ...adjust, ...patch } }, `ess.${clip.id}.${e.id}.adj`);
  const sub = overridden
    ? (v?.compId ? (comp ? `${comp.name} · pre-comp` : 'Missing pre-comp') : media?.name || 'Missing media')
    : `${media?.name || r.layer.name || 'Placeholder'} · original`;
  return (
    <div
      className="st-card hk-card"
      data-over={over || undefined}
      data-open={open || undefined}
      onDragOver={(ev) => {
        if (![...ev.dataTransfer.types].some((x) => x === MEDIA_MIME || x === COMP_MIME)) return;
        ev.preventDefault();
        ev.dataTransfer.dropEffect = 'copy';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(ev) => {
        setOver(false);
        // a pre-comp from the Project panel
        const compId = ev.dataTransfer.getData(COMP_MIME);
        if (compId) {
          ev.preventDefault();
          ev.stopPropagation();
          if (comps.some((x) => x.id === compId)) replaceWithComp(compId);
          else if (compId !== v?.compId) S().notify('That pre-comp holds this one: it can’t go inside it', 'error');
          return;
        }
        const id = ev.dataTransfer.getData(MEDIA_MIME);
        const m = id && doc.media.find((x) => x.id === id);
        if (!m) return;
        ev.preventDefault();
        ev.stopPropagation();
        if (accept(m)) replaceWith(m);
        else S().notify('A media slot takes a video, an image or a pre-comp', 'error');
      }}
    >
      <div className="hk-main">
        <button type="button" className="hk-thumb" onClick={replace} title="Replace (or drop media here)">
          {media?.thumb ? <img src={media.thumb} alt="" draggable={false} /> : <Icon className="w-5 h-5 opacity-50" />}
          <span className="hk-thumb-over"><Replace className="w-4 h-4" /></span>
        </button>
        <div className="hk-text">
          <span className="hk-label" title={e.label}>{e.label}</span>
          <span className="hk-sub" title={comp?.name || media?.name}>{sub}</span>
          {advanced && r.path.length > 0 && <span className="hk-path">in {r.path.join(' › ')}</span>}
        </div>
        <button type="button" className="st-btn sm hk-replace" onClick={replace}><Replace className="w-3.5 h-3.5" />Replace</button>
        <button type="button" className="ae-sw hk-gear" data-on={open || undefined} aria-expanded={open} aria-label={`${e.label}: fit, position and scale`} title="Fit, position and scale" onClick={() => setOpen((o) => !o)}><Settings2 className="w-3.5 h-3.5" /></button>
        {advanced && <button type="button" className="ae-sw" aria-label={`${e.label}: more`} title="Rename or remove" onClick={(ev) => onMenu(ev, e)}><MoreHorizontal className="w-3 h-3" /></button>}
      </div>
      {open && (
        <div className="hk-gearbox">
          {!base && <p className="hk-note">Replace it first: these settings are for the media that fills the slot.</p>}
          <div className="hk-opts">
            <span className="hk-opt-label">Fit</span>
            <Chips value={how} options={HOWS} label="Fit" onPick={(x) => setOpt({ fit: joinFit(x, area) })} />
          </div>
          <div className="hk-opts">
            <span className="hk-opt-label">In</span>
            <Chips value={area} options={AREAS} label="Fill what" onPick={(x) => setOpt({ fit: joinFit(how, x) })} />
          </div>
          <div className="hk-opts">
            <span className="hk-opt-label">Position</span>
            <span className="hk-point">
              <Scrub value={adjust.x} units={{ ...pct, step: 0.5, suffix: '%' }} onChange={(x) => setAdjust({ x })} disabled={!base} label="Left / right, in parts of the slot" />
              <Scrub value={adjust.y} units={{ ...pct, step: 0.5, suffix: '%' }} onChange={(y) => setAdjust({ y })} disabled={!base} label="Up / down, in parts of the slot" />
            </span>
          </div>
          <div className="hk-opts">
            <span className="hk-opt-label">Scale</span>
            <span className="hk-slider">
              <input type="range" className="st-range" min={0.25} max={4} step={0.01} value={Math.max(0.25, Math.min(4, adjust.zoom))} onChange={(ev) => setAdjust({ zoom: Number(ev.target.value) })} disabled={!base} aria-label="Scale" />
              <Scrub value={adjust.zoom} units={{ to: (x) => x * 100, from: (d) => Math.max(0.05, d / 100), step: 1, suffix: '%' }} onChange={(zoom) => setAdjust({ zoom })} disabled={!base} label="Scale inside the slot" />
            </span>
          </div>
          {isVideo && (
            <div className="hk-opts">
              <span className="hk-opt-label">If shorter</span>
              <Chips value={timing} options={MEDIA_TIMINGS} label="When the new video is shorter" onPick={(x) => setOpt({ timing: x })} />
            </div>
          )}
          <div className="hk-gear-foot">
            {adjusted && <button type="button" className="st-btn ghost sm" onClick={() => setOpt({ adjust: undefined })}><RotateCcw className="w-3 h-3" />Reset position & scale</button>}
            <span className="flex-1" />
            {overridden && <button type="button" className="st-btn ghost sm" onClick={() => resetValue(clip.id, e.id)}><RotateCcw className="w-3 h-3" />Original media</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function Chips({ value, options, label, onPick }) {
  return (
    <div className="hk-chips" role="radiogroup" aria-label={label}>
      {options.map(([id, text, about]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} data-on={value === id || undefined} title={about} onClick={() => onPick(id)}>{text}</button>
      ))}
    </div>
  );
}

const CONTROL_ICONS = { slider: SlidersHorizontal, angle: RotateCw, checkbox: SquareCheck, color: Palette, point: Crosshair, dropdown: ListChecks, text: Type };

const copyText = (text) => navigator.clipboard?.writeText(text).catch(() => {});
const raw = (step, suffix = '', lo = -Infinity, hi = Infinity) => ({ to: (x) => x, from: (d) => Math.max(lo, Math.min(hi, d)), step, suffix });

/** One custom control (hook("Name") in expressions). */
function CustomControl({ ctl, v, set, coalesce, label }) {
  switch (ctl.kind) {
    case 'slider': {
      const lo = ctl.min ?? 0, hi = ctl.max ?? 100;
      const n = Number(v) || 0;
      return (
        <span className="hk-slider">
          <input type="range" className="st-range" min={lo} max={hi} step={ctl.step ?? 1} value={Math.max(lo, Math.min(hi, n))} onChange={(ev) => set(Number(ev.target.value), coalesce)} aria-label={label} />
          <NumberBox value={Math.round(n * 100) / 100} onChange={(x) => set(Math.max(lo, Math.min(hi, x)), coalesce)} />
        </span>
      );
    }
    case 'angle':
      return <Scrub value={Number(v) || 0} units={raw(0.5, '°')} onChange={(x) => set(x, coalesce)} />;
    case 'checkbox':
      return <span className="hk-switch"><Switch checked={!!v} onChange={(on) => set(on)} label={label} /></span>;
    case 'color':
      return <input type="color" className="ae-color" value={/^#[0-9a-f]{6}$/i.test(v) ? v : '#ffffff'} onChange={(ev) => set(ev.target.value, coalesce)} aria-label={label} />;
    case 'point': {
      const [x, y] = Array.isArray(v) ? v : [0, 0];
      return (
        <span className="hk-point">
          <Scrub value={x} units={raw(1, ' px')} onChange={(n) => set([n, y], coalesce)} />
          <Scrub value={y} units={raw(1, ' px')} onChange={(n) => set([x, n], coalesce)} />
        </span>
      );
    }
    case 'dropdown': {
      const options = ctl.options?.length ? ctl.options : ['Option 1'];
      return (
        <select className="hk-select" value={Math.min(options.length, Math.max(1, Number(v) || 1))} onChange={(ev) => set(Number(ev.target.value))} aria-label={label}>
          {options.map((o, i) => <option key={i} value={i + 1}>{o}</option>)}
        </select>
      );
    }
    case 'text':
      return <textarea className="ae-ess-text" rows={Math.min(4, String(v ?? '').split('\n').length)} value={v ?? ''} onChange={(ev) => set(ev.target.value, coalesce)} aria-label={label} />;
    default:
      return <span className="ae-ec-note">Unknown control</span>;
  }
}
