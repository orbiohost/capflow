'use client';
/*
 * Effect Controls rows: one property (stopwatch, name, blue values, an inline slider on hover /
 * focus, ‹ ◆ › once animated, reset) and the static controls (blend mode, effect options).
 */
import { ChevronLeft, ChevronRight, Diamond, RotateCcw } from 'lucide-react';
import { shownName } from '../../../spelling';
import { useOpenStudio as useStudio } from '../../../store';
import * as ops from '../../../ops';
import { valueAt } from '../../../model';
import { edit } from '../../../actions';
import { useT } from '../../../i18n';
import { BLEND_MODES } from '../../../engine/catalog';
import { askConfirm, Dropdown, openMenu } from '../../ui';
import { ScrubbyNumber, Stopwatch } from '../../../ui-kit/fields';
import { PaintButton } from '../../../ui-kit/paint';
import { compAt, layersOf, setEffect, toggleStopwatch } from '../../../advanced/comp';
import { CurveEditor } from '../../../advanced/CurveEditor';
import { ShaderButton } from '../../../advanced/ShaderPanel';
import { LIQUIFY_BRUSH } from '../../WarpHandles';
import { upd } from '../common';
import { ScaleLink } from '../controls';
import { loadLut } from '../luts';
import { rowAnimated, rowEdited, rowTimes } from './sections';
import { findClip, projectTimeOf } from '../../../scope';

const S = useStudio.getState;
const near = (a, b) => Math.abs(a - b) < 1 / 120;
const commitClip = (clip, fn) => S().commit((d) => fn(d), undefined, { clips: [clip.id] });

/** Stopwatch on: a keyframe at the playhead on every key of the row. Off: asks, then removes them. */
async function toggleRow(clip, row, local, t) {
  if (rowAnimated(clip, row)) {
    const n = row.keys.reduce((s, k) => s + (clip.keyframes?.[k]?.length || 0), 0);
    const ok = await askConfirm({ title: t('Stop animating?'), message: `${t('This deletes')} ${n} ${t(n === 1 ? 'keyframe' : 'keyframes')} ${t('on')} ${t(row.label)}. ${t('The value at the playhead stays.')}`, confirmLabel: t('Delete keyframes'), danger: true });
    if (ok) commitClip(clip, (d) => toggleStopwatch(d, clip.id, row.keys, local));
    return;
  }
  upd(clip, (c) => {
    c.keyframes ||= {};
    for (const k of row.keys) {
      const v = valueAt(c, k, local);
      c.keyframes[k] = [{ t: Math.max(0, Math.min(c.duration, local)), v: typeof v === 'number' ? v : structuredClone(v), ease: 'easeInOut' }];
    }
  });
}

/** ◆ at the playhead: add on every key of the row, or remove them all if one is there. */
function toggleKey(clip, row, local) {
  commitClip(clip, (d) => {
    const c = findClip(d, clip.id);
    const has = row.keys.some((k) => c.keyframes?.[k]?.some((f) => near(f.t, local)));
    for (const k of row.keys) {
      const on = c.keyframes?.[k]?.some((f) => near(f.t, local));
      if (has === !!on) ops.toggleKeyframe(d, clip.id, k, local);
    }
  });
}

/** Back to the default (at the playhead, as a keyframe, when animated). */
const resetRow = (clip, row, local) => commitClip(clip, (d) => (row.id === 'scale' ? resetScale : resetKeys)(d, clip, row, local));
function resetScale(d, clip, row, local) {
  if (!rowAnimated(clip, row)) ops.linkScale(findClip(d, clip.id), clip.scaleLink !== false, true);
  ops.setScaleXY(d, clip.id, 1, 1, local);
}
const resetKeys = (d, clip, row, local) => (row.keys.forEach((k, i) => ops.setAnimated(d, clip.id, k, row.def[i], local)));

/** A keyframable property row. */
export function PropRow({ clip, row, local, lane }) {
  const t = useT();
  const animated = rowAnimated(clip, row);
  const edited = rowEdited(clip, row);
  const u = row.unit || { scale: 1, suffix: '' };
  const times = animated ? rowTimes(clip, row) : null;
  const prev = times && [...times].reverse().find((x) => x < local - 1e-4);
  const next = times?.find((x) => x > local + 1e-4);
  const onKey = times?.some((x) => near(x, local));
  const seek = (x) => S().scrubTo(projectTimeOf(clip, x));
  const slider = !row.paint && row.keys.length === 1 && Number.isFinite(u.min) && Number.isFinite(u.max);
  const value = (k) => valueAt(clip, k, local);
  const isScale = row.id === 'scale';
  const set = (k, shownValue) => (isScale && row.keys.length > 1 ? edit.setScale(clip, k === 'scaleY' ? 'y' : 'x', shownValue / u.scale) : edit.setProp(clip, k, shownValue / u.scale));
  const name = t(row.label);

  return (
    <div className="ec-row" data-animated={animated || undefined}>
      <div className="ec-left">
        <span className="ec-sw"><Stopwatch on={animated} onToggle={() => toggleRow(clip, row, local, t)} label={name} /></span>
        <span className="ec-name" title={name}>{name}</span>
        <span className="ec-vals">
          {row.paint ? (
            <PaintButton value={value(row.keys[0])} onChange={(v) => edit.setProp(clip, row.keys[0], v)} label={name} allowNone={row.keys[0] !== 'text.color'} width={44} height={18} />
          ) : row.path ? null : row.keys.map((k, n) => (
            <span key={k} className="ec-val">
              {row.axes && <span className="ec-axis">{row.axes[n]}</span>}
              <ScrubbyNumber value={value(k) * u.scale} onChange={(v) => set(k, v)} min={u.min} max={u.max} step={u.step} precision={u.step < 1 ? 1 : 0} suffix={u.suffix} ariaLabel={row.axes ? `${name} ${row.axes[n]}` : name} />
            </span>
          ))}
          {isScale && <ScaleLink clip={clip} />}
          {slider && (
            <input type="range" className="ec-slider st-range" min={u.min} max={u.max} step={u.step} value={Math.max(u.min, Math.min(u.max, value(row.keys[0]) * u.scale))} onChange={(e) => set(row.keys[0], Number(e.target.value))} aria-label={name} tabIndex={-1} />
          )}
        </span>
        <span className="ec-nav">
          {animated && (
            <>
              <button type="button" className="ec-icon" disabled={prev == null} onClick={() => seek(prev)} title={t('Previous keyframe')} aria-label={t('Previous keyframe')}><ChevronLeft className="w-3 h-3" strokeWidth={2.6} /></button>
              <button type="button" className={`ec-icon ec-diamond ${onKey ? 'on' : ''}`} onClick={() => toggleKey(clip, row, local)} title={onKey ? t('Remove keyframe') : t('Add keyframe')} aria-label={onKey ? t('Remove keyframe') : t('Add keyframe')} aria-pressed={!!onKey}>
                <Diamond className="w-3 h-3" fill={onKey ? 'currentColor' : 'none'} />
              </button>
              <button type="button" className="ec-icon" disabled={next == null} onClick={() => seek(next)} title={t('Next keyframe')} aria-label={t('Next keyframe')}><ChevronRight className="w-3 h-3" strokeWidth={2.6} /></button>
            </>
          )}
        </span>
        <span className="ec-reset">
          {edited && !row.paint && <button type="button" className="ec-icon" onClick={() => resetRow(clip, row, local)} title={t('Reset')} aria-label={`${t('Reset')} ${name}`}><RotateCcw className="w-3 h-3" /></button>}
        </span>
      </div>
      {lane}
    </div>
  );
}

/** A row whose value can't be keyframed: blend mode, an effect's option. */
export function StaticRow({ clip, row, section, lane }) {
  const t = useT();
  const name = t(row.label);
  let control = null;
  if (row.blend) {
    control = <Dropdown className="ec-drop" value={clip.blend || 'normal'} onChange={(v) => upd(clip, (c) => { c.blend = v; })} options={BLEND_MODES} ariaLabel={name} searchable={false} />;
  } else if (row.mode) {
    const e = section.effect;
    control = (
      <Dropdown className="ec-drop" value={e.params?.mode || row.mode[0]} ariaLabel={name} searchable={false}
        options={row.mode.map((m) => [m, m[0].toUpperCase() + m.slice(1)])}
        onChange={(v) => upd(clip, (c) => {
          const x = c.effects.find((f) => f.id === e.id);
          if (x) x.params = { ...x.params, mode: v };
        })} />
    );
  } else if (row.param) control = <GfxParam clip={clip} effect={section.effect} p={row.param} />;
  return (
    <div className={`ec-row ${row.param?.type === 'curve' ? 'tall' : ''}`}>
      <div className="ec-left">
        <span className="ec-sw" />
        <span className="ec-name" title={name}>{name}</span>
        <span className="ec-vals">{control}</span>
        <span className="ec-nav" />
        <span className="ec-reset" />
      </div>
      {lane}
    </div>
  );
}

/** An Advanced effect's non-animatable parameter (as the old Effect Controls drew them). */
function GfxParam({ clip, effect, p }) {
  const v = effect.params[p.key];
  const set = (value) => commitClip(clip, (d) => setEffect(d, clip.id, effect.id, { params: { [p.key]: value } }));
  if (p.type === 'curve') return <CurveEditor value={v} onChange={set} />;
  if (p.type === 'code') return <ShaderButton effect={effect} onApply={(params) => commitClip(clip, (d) => setEffect(d, clip.id, effect.id, { params }))} />;
  if (p.type === 'gradient') return <PaintButton value={v} onChange={set} label={shownName(p.label)} allowNone={false} width={110} height={16} />;
  if (p.type === 'color') return <PaintButton value={v || '#000000'} onChange={set} label={shownName(p.label)} allowNone={false} width={44} height={18} />;
  if (p.type === 'checkbox') return <label className="ec-check"><input type="checkbox" checked={!!v} onChange={(ev) => set(ev.target.checked ? 1 : 0)} />{v ? 'On' : 'Off'}</label>;
  if (p.type === 'value') return <ScrubbyNumber value={Number(v) || 0} onChange={set} min={p.min} max={p.max} step={p.step || 0.5} ariaLabel={p.label} />;
  if (p.type === 'select') {
    return <button type="button" className="ec-pick" onClick={(ev) => openMenu(ev, p.options.map(([ov, ol]) => ({ label: `${ov === v ? '✓  ' : '    '}${shownName(ol)}`, onClick: () => set(ov) })))}>{shownName(p.options.find(([ov]) => ov === v)?.[1] || p.options[0][1])}</button>;
  }
  if (p.type === 'words') return <WordsField value={v} label={shownName(p.label)} onChange={set} />;
  if (p.type === 'lut') return <LutPick value={v} onPick={set} />;
  if (p.type === 'strokes') return <LiquifyButtons clip={clip} effect={effect} />;
  if (p.type === 'warpHandles') return <HandlesButton effect={effect} />;
  if (p.type === 'layer') return <LayerPick clip={clip} value={v} onPick={set} />;
  return null;
}

/** Liquify: the brush on and off, and clearing its strokes. */
export function LiquifyButtons({ clip, effect, className = 'ec-pick' }) {
  const on = useStudio((s) => s.canvasTool?.type === 'liquify' && s.canvasTool.effectId === effect.id);
  const n = effect.params.strokes?.length || 0;
  return (
    <>
      <button type="button" className={className} aria-pressed={on} onClick={() => S().setCanvasTool(on ? null : { type: 'liquify', clipId: clip.id, effectId: effect.id, brush: { ...LIQUIFY_BRUSH } })}>{on ? 'Done' : 'Brush'}</button>
      {n > 0 && <button type="button" className={className} title="Take away the last stroke" onClick={() => commitClip(clip, (d) => setEffect(d, clip.id, effect.id, { params: { strokes: effect.params.strokes.slice(0, -1) } }))}>{n} stroke{n === 1 ? '' : 's'} ⌫</button>}
      {n > 0 && <button type="button" className={className} onClick={() => commitClip(clip, (d) => setEffect(d, clip.id, effect.id, { params: { strokes: [] } }))}>Clear</button>}
    </>
  );
}

/** Shows this effect's handles in the viewer, or none. */
export function HandlesButton({ effect, className = 'ec-pick' }) {
  const on = useStudio((s) => s.prefs.warpHandles !== 'none');
  return <button type="button" className={className} aria-pressed={on} onClick={() => S().setPref('warpHandles', on ? 'none' : effect.id)} title="Drag the points on the picture itself">{on ? 'Shown' : 'Hidden'}</button>;
}

/** A line of text, kept when the field is left or Enter is pressed. */
export function WordsField({ value, label, onChange }) {
  const v = value ?? '';
  return <input className="ec-words" key={v} defaultValue={v} maxLength={500} aria-label={label} onKeyDown={(ev) => { ev.stopPropagation(); if (ev.key === 'Enter') ev.currentTarget.blur(); }} onBlur={(ev) => ev.target.value !== v && onChange(ev.target.value)} />;
}

/** The project's LUTs (Colour tab), or a new .cube file. */
export function LutPick({ value, onPick, className = 'ec-pick' }) {
  const luts = useStudio((s) => s.doc.luts) || [];
  return <button type="button" className={className} onClick={(ev) => openMenu(ev, [{ label: 'None', onClick: () => onPick('') }, ...luts.map((l) => ({ label: l.name, onClick: () => onPick(l.id) })), '-', { label: 'Load a .cube file…', onClick: () => loadLut((l) => onPick(l.id)) }])}>{luts.find((l) => l.id === value)?.name || 'None'}</button>;
}

function LayerPick({ clip, value, onPick }) {
  const doc = useStudio((s) => s.doc);
  const layers = layersOf(compAt(doc, [])).filter((l) => l.clip.id !== clip.id && l.clip.kind !== 'audio');
  const cur = layers.find((l) => l.clip.id === value);
  return (
    <button type="button" className="ec-pick" onClick={(ev) => openMenu(ev, [{ label: 'None', onClick: () => onPick(null) }, '-', ...layers.map((l) => ({ label: `${l.index}. ${l.clip.name || l.clip.kind}`, onClick: () => onPick(l.clip.id) }))])}>
      {cur ? `${cur.index}. ${cur.clip.name || cur.clip.kind}` : 'None'}
    </button>
  );
}
