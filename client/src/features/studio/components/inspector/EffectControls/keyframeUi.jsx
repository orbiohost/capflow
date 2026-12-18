'use client';
/*
 * Effect Controls' keyframe editing: the small popover a keyframe opens (interpolation, time,
 * value, Edit curve, Delete) and the curve drawer at the bottom of the panel (ease curve with its
 * influence sliders, or the value graph).
 */
import { useState } from 'react';
import { Trash2, X } from 'lucide-react';
import { useStudio } from '../../../store';
import { useT } from '../../../i18n';
import { NumberBox, openMenu } from '../../ui';
import { PaintButton } from '../../../ui-kit/paint';
import { SegmentedControl } from '../../../ui-kit';
import { upd } from '../common';
import { KeyframeIcon } from '../keyframes/KeyframeIcon';
import { EaseCurve, EasePresets } from '../keyframes/EaseCurve';
import { ValueGraph } from '../keyframes/ValueGraph';
import { DEFAULT_INFLUENCE, applyAssist, assistOf, influenceOf, setInfluence, sideKind } from '../keyframes/ease';
import { frameOf, same, targetsAt } from './lanes';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = isMac ? '⌘' : 'Ctrl';

/** The Keyframe Assistant (F9 & co.): [id, label, shortcut, icon sides]. */
export const ASSISTS = [
  ['linear', 'Linear', null, ['linear', 'linear']],
  ['easy', 'Easy ease', 'F9', ['ease', 'ease']],
  ['easeIn', 'Ease in', '⇧F9', ['ease', 'linear']],
  ['easeOut', 'Ease out', `${MOD}⇧F9`, ['linear', 'ease']],
  ['smooth', 'Smooth', null, ['curve', 'curve']],
  ['hold', 'Hold', `${MOD}⌥H`, ['linear', 'hold']],
];

const useClip = (id) => useStudio((s) => s.doc?.clips.find((c) => c.id === id) || null);
const linkedPref = () => useStudio.getState().prefs.kfLinked ?? true;

/** Apply an assist to the row's keyframes at each time in `times`. */
export function assistAt(clip, row, times, mode) {
  upd(clip, (c) => {
    for (const t of times) for (const [k, i] of targetsAt(c.keyframes, row.keys, t, linkedPref())) applyAssist(c.keyframes[k], i, mode, DEFAULT_INFLUENCE);
  });
}

/** Delete the row's keyframes at each time in `times`. */
export function deleteAt(clip, rowsAndTimes) {
  upd(clip, (c) => {
    for (const { row, t } of rowsAndTimes) {
      for (const [k, i] of targetsAt(c.keyframes, row.keys, t, linkedPref())) {
        if (!c.keyframes[k]?.[i] || !same(c.keyframes[k][i].t, t)) continue;
        c.keyframes[k].splice(i, 1);
        if (!c.keyframes[k].length) delete c.keyframes[k];
      }
    }
  });
}

/** Open the popover beside the diamond `el`. */
export function openKeyframePopover(el, props) {
  const r = el.getBoundingClientRect();
  openMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.right + 4, clientY: r.top - 4 }, [
    { render: (close) => <KeyframePopover {...props} close={close} /> },
  ]);
}

function KeyframePopover({ clipId, row, t: t0, onEditCurve, close }) {
  const t = useT();
  const clip = useClip(clipId);
  const [time, setTime] = useState(t0);
  const at = clip && frameOf(clip, row, time);
  if (!clip || !at) return <div className="ec-pop"><p className="ec-note">{t('This keyframe is gone.')}</p></div>;
  const on = assistOf(at.frames, at.i);
  const hasNext = at.i < at.frames.length - 1;
  const moveTo = (v) => {
    const nt = Math.max(0, Math.min(clip.duration, v));
    upd(clip, (c) => {
      for (const [k, i] of targetsAt(c.keyframes, row.keys, time, linkedPref())) {
        c.keyframes[k][i].t = nt;
        c.keyframes[k].sort((a, b) => a.t - b.t);
      }
    });
    setTime(nt);
  };
  const scale = row.unit?.scale ?? 1;
  return (
    <div className="ec-pop" onPointerDown={(e) => e.stopPropagation()}>
      <div className="ec-pop-head">
        <span>{t(row.label)}</span>
        <button type="button" className="ec-icon" onClick={close} aria-label={t('Close')}><X className="w-3.5 h-3.5" /></button>
      </div>
      <div className="ec-assist" role="group" aria-label={t('Keyframe interpolation')}>
        {ASSISTS.map(([id, name, key, [a, b]]) => (
          <button key={id} type="button" aria-pressed={on === id} disabled={id === 'hold' && !hasNext} title={key ? `${t(name)} (${key})` : t(name)} onClick={() => assistAt(clip, row, [time], id)}>
            <KeyframeIcon size={13} inKind={a} outKind={b} />
            <span>{t(name)}</span>
          </button>
        ))}
      </div>
      <label className="ec-pop-row">
        <span>{t('Time')}</span>
        <NumberBox value={Math.round(time * 100) / 100} suffix="s" onChange={moveTo} />
      </label>
      {row.keys.map((k, n) => {
        const list = clip.keyframes?.[k];
        const i = list ? list.findIndex((f) => same(f.t, time)) : -1;
        if (i < 0) return null;
        const v = list[i].v;
        const label = row.axes ? `${t('Value')} ${row.axes[n]}` : t('Value');
        return (
          <label key={k} className="ec-pop-row">
            <span>{label}</span>
            {typeof v === 'number' ? (
              <NumberBox value={Math.round(v * scale * 100) / 100} suffix={row.unit?.suffix} onChange={(x) => upd(clip, (c) => { c.keyframes[k][i].v = x / scale; })} />
            ) : (
              <PaintButton value={v} label={label} allowNone={false} width={56} height={22} onChange={(x) => upd(clip, (c) => { c.keyframes[k][i].v = x; }, `kf:${k}`)} />
            )}
          </label>
        );
      })}
      <div className="ec-pop-foot">
        <button type="button" className="st-btn sm" disabled={!hasNext && at.i === 0} onClick={() => { close(); onEditCurve(hasNext ? time : at.frames[at.i - 1].t); }}>{t('Edit curve')}</button>
        <button type="button" className="st-btn sm danger" onClick={() => { close(); deleteAt(clip, [{ row, t: time }]); }} title={t('Delete (Del)')}>
          <Trash2 className="w-3.5 h-3.5" />{t('Delete')}
        </button>
      </div>
    </div>
  );
}

/* ---- the curve drawer ------------------------------------------------------------------------ */

function InfluenceRow({ frames, idx, onSet }) {
  const t = useT();
  const sides = [['in', 'Ease in'], ['out', 'Ease out']]
    .map(([side, label]) => ({ side, label, kind: sideKind(frames, idx, side), inf: influenceOf(frames, idx, side) }))
    .filter((s) => s.inf != null);
  if (!sides.length) return null;
  return (
    <div className="ec-influence">
      {sides.map(({ side, label, kind, inf }) => (
        <label key={side} className="ec-pop-row" title={t('Influence: how far the easing reaches. Easy ease is 33%.')}>
          <span>{t(label)}</span>
          <input type="range" className="st-range flex-1" min={1} max={100} step={1} value={Math.round(inf * 100)} disabled={kind === 'linear'} onChange={(e) => onSet(side, Number(e.target.value) / 100)} onDoubleClick={() => onSet(side, DEFAULT_INFLUENCE)} />
          <span className="ec-influence-val">{kind === 'linear' ? '—' : `${Math.round(inf * 100)}%`}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * The bottom drawer: the curve leaving the keyframe at `focus.t` on `row` (and the influence of
 * both its sides), or the row's value graph.
 */
export function CurveDrawer({ clip, row, focusT, range, local, onFocus, onClose }) {
  const t = useT();
  const [mode, setMode] = useState('curve');
  const numeric = row.keys.filter((k) => typeof clip.keyframes?.[k]?.[0]?.v === 'number');
  const [gk, setGk] = useState(null);
  const graphKey = numeric.includes(gk) ? gk : numeric[0];
  const at = frameOf(clip, row, focusT);
  const hasNext = at && at.i < at.frames.length - 1;
  const linked = useStudio((s) => s.prefs.kfLinked ?? true);
  const onTargets = (fn, coalesce) => upd(clip, (c) => {
    for (const [k, i] of targetsAt(c.keyframes, row.keys, focusT, linked)) if (c.keyframes[k]?.[i]) fn(c.keyframes[k], i);
  }, coalesce);
  const setCurve = (e, coalesce) => onTargets((list, i) => {
    if (i < list.length - 1) list[i].ease = Array.isArray(e) ? [...e] : e;
  }, coalesce ? `curve:${row.id}` : undefined);

  return (
    <div className="ec-drawer">
      <div className="ec-drawer-head">
        <span className="ec-drawer-title">{t(row.label)}{at && hasNext ? ` · ${at.f.t.toFixed(2)}s → ${at.frames[at.i + 1].t.toFixed(2)}s` : ''}</span>
        {numeric.length > 0 && <SegmentedControl size="sm" value={mode} onChange={setMode} options={[{ value: 'curve', label: t('Curve') }, { value: 'value', label: t('Value graph') }]} />}
        <button type="button" className="ec-icon" onClick={onClose} aria-label={t('Close the curve')}><X className="w-3.5 h-3.5" /></button>
      </div>
      {mode === 'value' && graphKey ? (
        <>
          {numeric.length > 1 && (
            <div className="ec-chips">
              {numeric.map((k, n) => <button key={k} type="button" className="ec-chip" aria-pressed={k === graphKey} onClick={() => setGk(k)}>{row.axes?.[n] || k}</button>)}
            </div>
          )}
          <ValueGraph clip={clip} k={graphKey} local={local} view={range} selT={at ? focusT : null} onSelect={(time) => onFocus(time)} />
        </>
      ) : at && hasNext ? (
        <>
          <EaseCurve value={at.f.ease} onChange={setCurve} />
          <EasePresets value={at.f.ease} onPick={(e) => setCurve(e)} />
          <InfluenceRow frames={at.frames} idx={at.i} onSet={(side, v) => onTargets((list, i) => setInfluence(list, i, side, v), `infl:${side}`)} />
        </>
      ) : (
        <p className="ec-note">{t('Pick a keyframe that has another one after it: the curve shapes the motion between two keyframes.')}</p>
      )}
    </div>
  );
}
