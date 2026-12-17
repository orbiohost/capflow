'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ClipboardPaste, Copy, Diamond, Maximize2, Minus, Plus, ScanLine, Trash2 } from 'lucide-react';
import { ANIMATABLE, formatTime } from '../../../model';
import { useStudio } from '../../../store';
import { edit } from '../../../actions';
import { useT } from '../../../i18n';
import { Btn, KeyframeNav, NumberBox, Section, Toggle } from '../../ui';
import { Segmented } from '../controls';
import { keyframeNav, upd } from '../common';
import { KeyframeIcon, useWidth } from './KeyframeIcon';
import { EaseCurve, EasePresets } from './EaseCurve';
import { ValueGraph } from './ValueGraph';
import { PaintButton } from '../../../ui-kit/paint';
import { DEFAULT_INFLUENCE, applyAssist, assistOf, influenceOf, linkedKeys, setInfluence, shown, sideKind, unitOf } from './ease';

const S = useStudio.getState;
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = isMac ? '⌘' : 'Ctrl';

/** The Keyframe Assistant, as in After Effects (F9 & co.). Icons show the keyframe it makes. */
const ASSISTS = [
  ['linear', 'Linear', 'Constant speed through the keyframe', null, ['linear', 'linear']],
  ['easy', 'Easy ease', 'Slow into and out of the keyframe', 'F9', ['ease', 'ease']],
  ['easeIn', 'Ease in', 'Slow down into the keyframe', '⇧F9', ['ease', 'linear']],
  ['easeOut', 'Ease out', 'Speed up out of the keyframe', `${MOD}⇧F9`, ['linear', 'ease']],
  ['hold', 'Hold', 'Keep the value until the next keyframe, then jump', `${MOD}⌥H`, ['linear', 'hold']],
];

const PAINT_LABELS = { 'shape.fill': 'Fill', 'shape.stroke': 'Outline', 'text.color': 'Text colour', 'text.strokeColor': 'Stroke colour', 'text.bgColor': 'Background', fill: 'Colour' };
const labelOf = (clip, k) => (k.startsWith('fx.') ? `Effect: ${clip.effects.find((e) => e.id === k.slice(3))?.type || '?'}` : ANIMATABLE.find((a) => a.key === k)?.label || PAINT_LABELS[k] || k);
const same = (a, b) => Math.abs(a - b) < 1e-4;

export function KeyframesTab({ clip, local }) {
  const t = useT();
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const linked = useStudio((s) => s.prefs.kfLinked ?? true);
  // mask paths (Advanced mode) hold shapes, not numbers: they are edited in the layer timeline
  const keys = Object.keys(clip.keyframes || {}).filter((k) => clip.keyframes[k]?.length && !k.endsWith('.path'));
  const [sel, setSel] = useState(null); // { key, t } — by time, so it survives re-sorting
  // more keyframes picked with a box or Shift-click: [{ key, t }] (sel is the one being edited)
  const [multi, setMulti] = useState([]);
  const [box, setBox] = useState(null); // the selection box, in .st-dope pixels
  const dopeRef = useRef(null);
  const [graphKey, setGraphKey] = useState(null);
  const [graphMode, setGraphMode] = useState('curve');
  const tv = useTimeView(clip, fps);

  const frames = sel ? clip.keyframes?.[sel.key] : null;
  const idx = frames ? frames.findIndex((f) => same(f.t, sel.t)) : -1;
  const kf = idx >= 0 ? frames[idx] : null;
  const hasNext = kf && idx < frames.length - 1;
  // the value graph draws numbers: colour / gradient keys aren't on it
  const graphable = keys.filter((k) => typeof clip.keyframes[k][0]?.v === 'number');
  const shownKey = graphable.includes(graphKey) ? graphKey : sel?.key && graphable.includes(sel.key) ? sel.key : graphable[0];

  // opened with the playhead on a keyframe: start with it selected
  useEffect(() => {
    for (const k of keys) {
      const f = clip.keyframes[k].find((x) => Math.abs(x.t - local) < 1 / 120);
      if (f) return setSel({ key: k, t: f.t });
    }
    return undefined;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // the keyframe went away (deleted, undone, clip trimmed)
  useEffect(() => {
    if (sel && idx < 0) setSel(null);
  }, [sel, idx]);
  // and drop picked keyframes that no longer exist
  const exists = (m) => clip.keyframes?.[m.key]?.some((f) => same(f.t, m.t));
  useEffect(() => {
    if (multi.some((m) => !exists(m))) setMulti((ms) => ms.filter(exists));
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (key, time, seek = true, keepMulti = false) => {
    if (!keepMulti) setMulti([]);
    setSel({ key, t: time });
    setGraphKey(key);
    if (seek) S().scrubTo(clip.start + time);
  };

  /** Run fn(frames, i) on the selected keyframe, and on the ones linked to it when linking is on. */
  const onSelected = (fn, coalesce) => {
    if (!kf) return;
    upd(clip, (c) => {
      const targets = linked ? linkedKeys(c.keyframes, sel.key, sel.t) : [[sel.key, idx]];
      for (const [k, i] of targets) if (c.keyframes[k]?.[i]) fn(c.keyframes[k], i, k);
    }, coalesce);
  };
  const many = multi.length > 1;
  /** Run fn(frames, i) on every picked keyframe (the box selection). */
  const onPicked = (fn) => upd(clip, (c) => {
    for (const m of multi) {
      const list = c.keyframes[m.key];
      const i = list ? list.findIndex((f) => same(f.t, m.t)) : -1;
      if (i >= 0) fn(list, i, m.key);
    }
  });
  const assist = (mode) => (many ? onPicked((list, i) => applyAssist(list, i, mode, DEFAULT_INFLUENCE)) : onSelected((list, i) => applyAssist(list, i, mode, DEFAULT_INFLUENCE)));
  const remove = () => {
    if (many) {
      // highest index first, so the earlier positions stay valid
      upd(clip, (c) => {
        const byKey = {};
        for (const m of multi) (byKey[m.key] ||= []).push(m.t);
        for (const [k, ts] of Object.entries(byKey)) {
          if (!c.keyframes[k]) continue;
          c.keyframes[k] = c.keyframes[k].filter((f) => !ts.some((t) => same(f.t, t)));
          if (!c.keyframes[k].length) delete c.keyframes[k];
        }
      });
      setMulti([]);
      setSel(null);
      return;
    }
    if (!kf) return;
    upd(clip, (c) => {
      const targets = linked ? linkedKeys(c.keyframes, sel.key, sel.t) : [[sel.key, idx]];
      for (const [k, i] of targets) {
        c.keyframes[k].splice(i, 1);
        if (!c.keyframes[k].length) delete c.keyframes[k];
      }
    });
    setSel(null);
  };
  const step = (dir) => {
    if (!frames) return;
    const j = idx + dir;
    if (j >= 0 && j < frames.length) select(sel.key, frames[j].t);
  };

  // After Effects' shortcuts while a keyframe is selected here (capture: before the timeline's own keys)
  const live = useRef({});
  live.current = { kf: kf || (many ? true : null), assist, remove, hasNext };
  useEffect(() => {
    const onKey = (e) => {
      const L = live.current;
      if (!L.kf) return;
      const el = document.activeElement;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      const mod = e.ctrlKey || e.metaKey;
      let act = null;
      if (e.key === 'F9') act = mod && e.shiftKey ? 'easeOut' : e.shiftKey ? 'easeIn' : 'easy';
      else if (mod && e.altKey && e.code === 'KeyH') act = 'hold';
      else if (e.key === 'Delete' || e.key === 'Backspace') act = 'delete';
      else if (e.key === 'Escape') act = 'deselect';
      if (!act) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (act === 'delete') L.remove();
      else if (act === 'deselect') (setSel(null), setMulti([]));
      else L.assist(act);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  /**
   * Drag on empty lane space: a box that picks the keyframes inside it (Shift adds to them). A click
   * without dragging moves the playhead there, as before.
   */
  const startBox = (e) => {
    const track = e.target.closest?.('.st-lane-track');
    if (!track || e.target.closest('.st-lane-kf') || e.button !== 0 || e.pointerType === 'touch') return;
    const root = dopeRef.current;
    if (!root) return;
    e.preventDefault();
    const r0 = root.getBoundingClientRect();
    const x0 = e.clientX - r0.left, y0 = e.clientY - r0.top;
    const base = e.shiftKey || e.ctrlKey || e.metaKey ? multi : [];
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4) return;
      moved = true;
      const r = root.getBoundingClientRect();
      const x1 = Math.max(0, Math.min(r.width, ev.clientX - r.left)), y1 = Math.max(0, Math.min(r.height, ev.clientY - r.top));
      const b = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      setBox(b);
      const hits = [];
      for (const el of root.querySelectorAll('.st-lane-kf[data-k]')) {
        const k = el.getBoundingClientRect();
        const cx = k.left + k.width / 2 - r.left, cy = k.top + k.height / 2 - r.top;
        if (cx >= b.x - 4 && cx <= b.x + b.w + 4 && cy >= b.y - 4 && cy <= b.y + b.h + 4) hits.push({ key: el.dataset.k, t: Number(el.dataset.t) });
      }
      const next = [...base, ...hits.filter((h) => !base.some((m) => m.key === h.key && same(m.t, h.t)))];
      setMulti(next);
      if (next.length) {
        setSel(next[next.length - 1]);
        setGraphKey(next[next.length - 1].key);
      }
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setBox(null);
      if (moved) return;
      // a click: the playhead goes there, and the picked keyframes are let go
      const r = track.getBoundingClientRect();
      const lane = track.dataset.range?.split(',').map(Number);
      if (lane) S().scrubTo(clip.start + Math.max(0, Math.min(clip.duration, lane[0] + ((ev.clientX - r.left) / r.width) * (lane[1] - lane[0]))));
      if (!base.length) setMulti([]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Move every picked keyframe by dt seconds (from where they were when the drag began). */
  const groupStart = useRef(null);
  const moveGroup = (phase, dt) => {
    if (phase === 'start') {
      groupStart.current = { keyframes: structuredClone(clip.keyframes), picked: multi.map((m) => ({ ...m })) };
      return;
    }
    const g = groupStart.current;
    if (!g) return;
    // keep the group inside the clip
    const ts = g.picked.map((m) => m.t);
    const lo = -Math.min(...ts), hi = clip.duration - Math.max(...ts);
    const d = Math.max(lo, Math.min(hi, Math.round(dt * fps) / fps));
    upd(clip, (c) => {
      c.keyframes = structuredClone(g.keyframes);
      for (const m of g.picked) {
        const f = c.keyframes[m.key]?.find((x) => same(x.t, m.t));
        if (f) f.t = m.t + d;
      }
      // a moved keyframe landing on one that stayed replaces it
      for (const k of Object.keys(c.keyframes)) {
        const list = c.keyframes[k].sort((a, b) => a.t - b.t);
        c.keyframes[k] = list.filter((f, i) => i === list.length - 1 || !same(f.t, list[i + 1].t) || g.picked.some((m) => m.key === k && same(m.t + d, f.t)));
      }
    }, 'kf-group');
    if (phase === 'end') {
      const moved = g.picked.map((m) => ({ key: m.key, t: m.t + d }));
      setMulti(moved);
      if (sel) setSel((s) => moved.find((m) => m.key === s.key) || s);
      groupStart.current = null;
    }
  };

  const others = kf && linked ? linkedKeys(clip.keyframes, sel.key, sel.t).filter(([k]) => k !== sel.key) : [];
  const allLinked = kf ? linkedKeys(clip.keyframes, sel.key, sel.t) : [];
  const assistOn = kf ? assistOf(frames, idx) : null;

  return (
    <div ref={tv.wheelRef}>
      <Section
        title={t('Keyframes')}
        info="Add a keyframe with the ◇ next to any slider (position, scale, rotation, opacity, crop, volume, colour, effect strength), move the playhead and change the value. Here you can retime keyframes by dragging them and shape how the motion speeds up and slows down."
        right={<span className="normal-case tracking-normal tabular-nums">{formatTime(local)}</span>}
      >
        {!keys.length ? (
          <div className="st-kf-empty">
            <Diamond className="w-4 h-4" />
            <p>No keyframes yet. Click the <b>◇</b> next to a slider in the other tabs to start animating it from the playhead.</p>
          </div>
        ) : (
          <div className="st-dope" ref={dopeRef} onPointerDown={(e) => startBox(e)} style={{ position: 'relative' }}>
            {box && <div className="st-kf-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}
            <div className="st-lane st-lane-rulerrow">
              <div className="st-zoom" role="group" aria-label="Zoom the keyframe timeline">
                <button type="button" className="st-kf-nav" onClick={() => tv.zoomBy(1.6)} disabled={tv.whole} title="Zoom out (Ctrl / ⌘ + wheel)" aria-label="Zoom out"><Minus className="w-3 h-3" /></button>
                <button type="button" className="st-kf-nav" onClick={() => tv.zoomBy(1 / 1.6)} disabled={tv.atMin} title="Zoom in (Ctrl / ⌘ + wheel)" aria-label="Zoom in"><Plus className="w-3 h-3" /></button>
                <button type="button" className="st-kf-nav" onClick={tv.fitKeys} title="Fit all keyframes" aria-label="Fit all keyframes"><ScanLine className="w-3 h-3" /></button>
                <button type="button" className="st-kf-nav" onClick={tv.reset} disabled={tv.whole} title="Whole clip" aria-label="Show the whole clip"><Maximize2 className="w-3 h-3" /></button>
              </div>
              <Ruler clip={clip} local={local} range={tv.range} fps={fps} />
            </div>
            {keys.map((k) => (
              <Lane
                key={k}
                clip={clip}
                k={k}
                label={labelOf(clip, k)}
                local={local}
                fps={fps}
                range={tv.range}
                linked={linked}
                selT={sel?.key === k ? sel.t : null}
                marked={multi.filter((m) => m.key === k).map((m) => m.t)}
                onGroupDrag={many && multi.some((m) => m.key === k) ? moveGroup : null}
                onPick={(time) => {
                  // Shift / Ctrl-click: add or remove one keyframe from the picked set
                  const me = { key: k, t: time };
                  const base = multi.length ? multi : sel ? [sel] : [];
                  const has = base.some((m) => m.key === k && same(m.t, time));
                  const next = has ? base.filter((m) => !(m.key === k && same(m.t, time))) : [...base, me];
                  setMulti(next);
                  if (!has) select(k, time, false, true);
                }}
                linkedT={kf && linked && k !== sel.key && allLinked.some(([lk]) => lk === k) ? sel.t : null}
                active={k === shownKey}
                onSelect={(time, seek) => select(k, time, seek)}
                onShow={() => setGraphKey(k)}
              />
            ))}
            {!tv.whole && <ScrollBar dur={clip.duration} range={tv.range} onPan={tv.panTo} />}
          </div>
        )}
        <div className="flex gap-1 flex-wrap mt-2">
          <Btn size="sm" onClick={edit.copyKeyframes} disabled={!keys.length}><Copy className="w-3.5 h-3.5" />{t('Copy keyframes')}</Btn>
          <Btn size="sm" onClick={edit.pasteKeyframes} disabled={!S().keyframeClipboard}><ClipboardPaste className="w-3.5 h-3.5" />{t('Paste keyframes')}</Btn>
        </div>
      </Section>

      {kf && (
        <Section
          title={`${labelOf(clip, sel.key)} · ${idx + 1} of ${frames.length}`}
          right={
            <span className="flex items-center gap-0.5 normal-case tracking-normal">
              <button type="button" className="st-kf-nav" disabled={idx <= 0} onClick={() => step(-1)} title="Previous keyframe" aria-label="Previous keyframe"><ChevronLeft className="w-3.5 h-3.5" /></button>
              <button type="button" className="st-kf-nav" disabled={idx >= frames.length - 1} onClick={() => step(1)} title="Next keyframe" aria-label="Next keyframe"><ChevronRight className="w-3.5 h-3.5" /></button>
            </span>
          }
        >
          <div className="st-assist" role="group" aria-label="Keyframe interpolation">
            {ASSISTS.map(([id, name, help, key, [a, b]]) => (
              <button key={id} type="button" className="st-assist-btn" aria-pressed={assistOn === id} title={`${name}: ${help}${key ? ` (${key})` : ''}`} onClick={() => assist(id)} disabled={id === 'hold' && !hasNext}>
                <KeyframeIcon size={14} inKind={a} outKind={b} />
                <span>{name}</span>
              </button>
            ))}
          </div>

          <InfluenceRow frames={frames} idx={idx} onSet={(side, v) => onSelected((list, i) => setInfluence(list, i, side, v), `infl:${side}`)} />

          <div className="st-row mt-1">
            <span className="st-label w-[52px] shrink-0">Time</span>
            <NumberBox value={Math.round(kf.t * 100) / 100} suffix="s" onChange={(v) => {
              const nt = Math.max(0, Math.min(clip.duration, v));
              onSelected((list, i) => {
                list[i].t = nt;
                list.sort((x, y) => x.t - y.t);
              });
              setSel({ key: sel.key, t: nt });
            }} />
            <span className="st-label w-[44px] shrink-0 text-right pr-1">Value</span>
            {/* in the same units as the property's slider (Position 25, Opacity 80%…) */}
            {typeof kf.v === 'number' ? (
              <NumberBox value={Math.round(kf.v * unitOf(sel.key).scale * 100) / 100} suffix={unitOf(sel.key).suffix} onChange={(v) => upd(clip, (c) => { c.keyframes[sel.key][idx].v = v / unitOf(sel.key).scale; })} />
            ) : (
              // a colour / gradient keyframe
              <PaintButton value={kf.v} label="Keyframe colour" allowNone={false} width={56} height={22} onChange={(v) => upd(clip, (c) => { c.keyframes[sel.key][idx].v = v; }, `kf:${sel.key}`)} />
            )}
          </div>

          {allLinked.length > 1 && (
            <Toggle
              label={`Edit with ${allLinked.filter(([k]) => k !== sel.key).map(([k]) => labelOf(clip, k)).join(', ')} at this time`}
              checked={linked}
              onChange={(v) => S().setPref('kfLinked', v)}
            />
          )}

          <Btn size="sm" variant="danger" className="mt-1.5" onClick={remove} title="Delete (Del)">
            <Trash2 className="w-3.5 h-3.5" />Delete keyframe{linked && others.length ? 's' : ''}
          </Btn>
        </Section>
      )}

      {keys.length > 0 && (
        <Section title="Graph" info="Ease curve: how the motion speeds up and slows down between the selected keyframe and the next one. Value graph: the property's value over the whole clip; drag keyframes to retime or change them.">
          <Segmented value={graphMode} onChange={setGraphMode} options={[['curve', 'Ease curve'], ['value', 'Value graph']]} />
          <div className="mt-2">
            {graphMode === 'value' ? (
              <>
                {graphable.length > 1 && (
                  <div className="st-kf-props">
                    {graphable.map((k) => (
                      <button key={k} type="button" className="st-chip !h-6 !px-2" aria-pressed={k === shownKey} onClick={() => setGraphKey(k)}>{labelOf(clip, k)}</button>
                    ))}
                  </div>
                )}
                {shownKey ? <ValueGraph clip={clip} k={shownKey} local={local} view={tv.range} selT={sel?.key === shownKey ? sel.t : null} onSelect={(time) => setSel({ key: shownKey, t: time })} /> : <p className="st-label">Colours and gradients have no value graph.</p>}
              </>
            ) : hasNext ? (
              <CurvePanel clip={clip} sel={sel} idx={idx} frames={frames} onSelected={onSelected} />
            ) : (
              <p className="st-label py-2">
                {kf ? 'This is the last keyframe: the curve belongs to the motion between two keyframes. ' : 'Select a keyframe to shape the motion that leaves it. '}
                {kf && idx > 0 && <button type="button" className="underline underline-offset-2" style={{ color: 'var(--s-accent-text)' }} onClick={() => step(-1)}>Edit the one before it</button>}
              </p>
            )}
          </div>
        </Section>
      )}
    </div>
  );
}

function InfluenceRow({ frames, idx, onSet }) {
  const sides = [['in', 'Ease in'], ['out', 'Ease out']]
    .map(([side, label]) => ({ side, label, kind: sideKind(frames, idx, side), inf: influenceOf(frames, idx, side) }))
    .filter((s) => s.inf != null);
  if (!sides.length) return null;
  return (
    <div className="st-influence">
      {sides.map(({ side, label, kind, inf }) => (
        <label key={side} className="st-row" title={`Influence: how far the ${side === 'in' ? 'slow-down reaches back' : 'speed-up reaches ahead'} along the motion. Easy ease is 33%.`}>
          <span className="st-label w-[52px] shrink-0">{label}</span>
          <input type="range" className="st-range flex-1" min={1} max={100} step={1} value={Math.round(inf * 100)} disabled={kind === 'linear'} onChange={(e) => onSet(side, Number(e.target.value) / 100)} onDoubleClick={() => onSet(side, DEFAULT_INFLUENCE)} />
          <span className="st-influence-val tabular-nums">{kind === 'linear' ? '—' : `${Math.round(inf * 100)}%`}</span>
        </label>
      ))}
    </div>
  );
}

function CurvePanel({ clip, sel, idx, frames, onSelected }) {
  const value = frames[idx].ease;
  // the outgoing segment of each linked keyframe gets the same curve
  const setCurve = (e, coalesce) => onSelected((list, i) => {
    if (i < list.length - 1) list[i].ease = Array.isArray(e) ? [...e] : e;
  }, coalesce ? `curve:${sel.key}` : undefined);
  const toAll = () => upd(clip, (c) => {
    for (const f of c.keyframes[sel.key].slice(0, -1)) f.ease = Array.isArray(value) ? [...value] : value;
  });
  return (
    <>
      <div className="flex items-center gap-2 mb-1.5">
        <span className="st-label flex-1 truncate">{`${frames[idx].t.toFixed(2)}s → ${frames[idx + 1].t.toFixed(2)}s`}</span>
        {frames.length > 2 && <Btn size="sm" variant="ghost" onClick={toAll} title={`Use this curve between every keyframe of ${labelOf(clip, sel.key)}`}>Use on all</Btn>}
      </div>
      <EaseCurve value={value} onChange={setCurve} />
      <EasePresets value={value} onPick={(e) => setCurve(e)} />
    </>
  );
}

/**
 * One property's keyframes along the clip (a dope-sheet row). Click a keyframe to select it,
 * drag it to retime (snaps to frames, the playhead and other keyframes; Alt: no snapping).
 * With linking on, keyframes at the same moment on other properties move with it.
 */
function Lane({ clip, k, label, local, fps, range, linked, selT, linkedT, marked = [], active, onSelect, onShow, onPick, onGroupDrag }) {
  const ref = useRef(null);
  const frames = clip.keyframes[k];
  const dur = Math.max(1e-3, clip.duration);
  const [v0, v1] = range;
  const span = Math.max(1e-6, v1 - v0);
  const pct = (t) => `${((t - v0) / span) * 100}%`;
  const timeAt = (clientX, r) => v0 + ((clientX - r.left) / r.width) * span;
  const snaps = useMemo(() => [...new Set(Object.values(clip.keyframes || {}).flat().map((f) => f.t))], [clip.keyframes]);

  const drag = (i) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    const f0 = frames[i];
    if (e.shiftKey || e.ctrlKey || e.metaKey) return onPick?.(f0.t);
    // one of several picked keyframes: they all move together
    if (onGroupDrag && marked.some((t) => same(t, f0.t))) {
      const r = ref.current.getBoundingClientRect();
      const x0 = e.clientX;
      let moved = false;
      const move = (ev) => {
        if (!moved && Math.abs(ev.clientX - x0) < 3) return;
        if (!moved) onGroupDrag('start', 0);
        moved = true;
        onGroupDrag('move', ((ev.clientX - x0) / r.width) * span);
      };
      const up = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        if (moved) onGroupDrag('end', ((ev.clientX - x0) / r.width) * span);
        else onSelect(f0.t, false);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      return;
    }
    onSelect(f0.t, false);
    const r = ref.current.getBoundingClientRect();
    const x0 = e.clientX;
    const minT = i > 0 ? frames[i - 1].t + 1 / fps : 0;
    const maxT = i < frames.length - 1 ? frames[i + 1].t - 1 / fps : dur;
    let moved = false;
    let cur = f0.t;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      let t = timeAt(ev.clientX, r);
      if (!ev.altKey) {
        const px = (tt) => ((tt - v0) / span) * r.width;
        const targets = [S().time - clip.start, ...snaps.filter((s) => !same(s, f0.t))];
        const hit = targets.find((s) => Math.abs(px(s) - px(t)) < 6);
        t = hit ?? Math.round(t * fps) / fps;
      }
      t = Math.max(minT, Math.min(maxT, t));
      const from = cur;
      cur = t;
      upd(clip, (c) => {
        const targets = linked ? linkedKeys(c.keyframes, k, from) : [[k, c.keyframes[k].findIndex((f) => same(f.t, from))]];
        for (const [kk, j] of targets) {
          const list = c.keyframes[kk];
          if (!list?.[j]) continue;
          // a linked keyframe can't jump over its own neighbours
          const lo = j > 0 ? list[j - 1].t + 1 / fps : 0;
          const hi = j < list.length - 1 ? list[j + 1].t - 1 / fps : c.duration;
          list[j].t = Math.max(lo, Math.min(hi, t));
        }
      }, `lane:${k}`);
      onSelect(t, false);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      S().scrubTo(clip.start + cur);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className={`st-lane ${active ? 'shown' : ''}`}>
      <div className="st-lane-head">
        <button type="button" className="st-lane-name" onClick={onShow} title={`Show ${label} in the graph`}>{label}</button>
        <KeyframeNav kf={keyframeNav(clip, k, local)} />
        <button type="button" className="st-kf-nav st-lane-del" title={`Remove all ${label} keyframes`} aria-label={`Remove all ${label} keyframes`} onClick={() => upd(clip, (c) => delete c.keyframes[k])}>
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
      <div
        ref={ref}
        className="st-lane-track"
        data-timeview
        data-range={`${v0},${v1}`}
        title="Click to move the playhead · drag to box-select keyframes (Shift adds)"
      >
        {local >= v0 && local <= v1 && <span className="st-lane-play" style={{ left: pct(local) }} />}
        {frames.map((f, i) => (f.t < v0 - span * 0.03 || f.t > v1 + span * 0.03) ? null : (
          <span
            key={i}
            className="st-lane-kf"
            data-k={k}
            data-t={f.t}
            style={{ left: pct(f.t) }}
            onPointerDown={drag(i)}
            title={`${f.t.toFixed(2)}s · ${shown(k, f.v)}`}
          >
            <KeyframeIcon
              size={13}
              inKind={sideKind(frames, i, 'in')}
              outKind={sideKind(frames, i, 'out')}
              selected={(selT != null && same(f.t, selT)) || (linkedT != null && same(f.t, linkedT)) || marked.some((t) => same(t, f.t))}
            />
          </span>
        ))}
      </div>
    </div>
  );
}

/* ---- the zoomable time window shared by the lanes, the ruler and the value graph ------------ */

/**
 * The visible part of the clip, [from, to] in clip seconds. Ctrl / ⌘ + wheel (or a trackpad pinch)
 * zooms around the pointer, a sideways wheel or Shift + wheel pans; at most 4 frames fill the width.
 * Elements that show this window carry data-timeview (and data-pad-l / data-pad-r for inner padding).
 */
function useTimeView(clip, fps) {
  const dur = Math.max(1e-3, clip.duration);
  const minSpan = Math.min(dur, Math.max(4 / fps, 0.04));
  const [view, setView] = useState(null); // null = whole clip
  const clamp = ([a, b]) => {
    const span = Math.min(dur, Math.max(minSpan, b - a));
    const from = Math.max(0, Math.min(dur - span, a));
    return [from, from + span];
  };
  const range = clamp(view ?? [0, dur]);
  const whole = range[1] - range[0] >= dur - 1e-6;
  const atMin = range[1] - range[0] <= minSpan + 1e-6;
  const live = useRef({});
  live.current = { range, dur, clamp };

  const zoomAround = (factor, anchor) =>
    setView((v) => {
      const { clamp: c, dur: d } = live.current;
      const [a, b] = c(v ?? [0, d]);
      const at = anchor ?? (a + b) / 2;
      const f = (at - a) / (b - a);
      const span = (b - a) * factor;
      const next = c([at - f * span, at - f * span + span]);
      return next[1] - next[0] >= d - 1e-6 ? null : next;
    });
  const panTo = (from) => setView((v) => {
    const { clamp: c, dur: d } = live.current;
    const [a, b] = c(v ?? [0, d]);
    return c([from, from + (b - a)]);
  });
  const fitKeys = () => {
    const times = Object.values(clip.keyframes || {}).flat().map((f) => f.t);
    if (times.length < 2) return setView(null);
    const lo = Math.min(...times), hi = Math.max(...times);
    const pad = Math.max((hi - lo) * 0.08, 2 / fps);
    setView(clamp([lo - pad, hi + pad]));
  };

  // wheel: zoom with Ctrl / ⌘ (also trackpad pinch), pan sideways; plain scrolling still scrolls the panel
  const node = useRef(null);
  const wheelRef = useCallback((el) => {
    if (node.current === el) return;
    node.current?.removeEventListener('wheel', node.current.__tv);
    node.current = el;
    if (!el) return;
    el.__tv = (e) => {
      const host = e.target.closest?.('[data-timeview]');
      if (!host) return;
      const { range: [a, b] } = live.current;
      const r = host.getBoundingClientRect();
      const pl = Number(host.dataset.padL || 0), pr = Number(host.dataset.padR || 0);
      const w = Math.max(1, r.width - pl - pr);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const at = a + ((e.clientX - r.left - pl) / w) * (b - a);
        zoomAround(Math.exp(e.deltaY * 0.0025), at);
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        e.preventDefault();
        const d = (e.shiftKey ? e.deltaY : e.deltaX) || e.deltaY;
        panTo(a + (d / w) * (b - a));
      }
    };
    el.addEventListener('wheel', el.__tv, { passive: false });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return { range, whole, atMin, zoomBy: (f) => zoomAround(f), panTo, fitKeys, reset: () => setView(null), wheelRef };
}

const STEPS = [1, 2, 5, 10, 15]; // frames, then seconds below
const SEC_STEPS = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300];

/** Time ticks over the visible window; click or drag to move the playhead. */
function Ruler({ clip, local, range, fps }) {
  const [ref, width] = useWidth(200);
  const [a, b] = range;
  const span = b - a;
  // as many labelled ticks as fit (a label needs ~46px); frames when zoomed right in
  const most = Math.max(2, Math.floor(width / 46));
  const frameStep = STEPS.find((n) => span / (n / fps) <= most);
  const step = frameStep && frameStep / fps < 0.1 ? frameStep / fps : SEC_STEPS.find((s) => span / s <= most) || 600;
  const inFrames = frameStep && frameStep / fps < 0.1;
  const ticks = [];
  for (let t = Math.ceil(a / step - 1e-6) * step; t <= b + 1e-6; t += step) ticks.push(t);
  const label = (t) => (inFrames ? `${Math.round(t * fps)}f` : step < 1 ? `${t.toFixed(step < 0.5 ? 2 : 1)}s` : `${Math.round(t)}s`);
  const scrub = (e) => {
    const r = ref.current.getBoundingClientRect();
    const go = (ev) => useStudio.getState().scrubTo(clip.start + Math.max(0, Math.min(clip.duration, a + ((ev.clientX - r.left) / r.width) * span)));
    go(e);
    const up = () => {
      window.removeEventListener('pointermove', go);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', go);
    window.addEventListener('pointerup', up);
  };
  return (
    <div ref={ref} className="st-ruler" data-timeview onPointerDown={scrub} title="Click or drag to move the playhead · Ctrl / ⌘ + wheel to zoom">
      {ticks.map((t) => (
        <span key={t.toFixed(5)} className="st-ruler-tick" style={{ left: `${((t - a) / span) * 100}%` }}>
          {label(t)}
        </span>
      ))}
      {local >= a && local <= b && <span className="st-ruler-play" style={{ left: `${((local - a) / span) * 100}%` }} />}
    </div>
  );
}

/** Which part of the clip is in view; drag the thumb to pan. Only shown while zoomed in. */
function ScrollBar({ dur, range, onPan }) {
  const ref = useRef(null);
  const [a, b] = range;
  const drag = (e) => {
    e.preventDefault();
    const r = ref.current.getBoundingClientRect();
    const x0 = e.clientX, a0 = a;
    const move = (ev) => onPan(a0 + ((ev.clientX - x0) / r.width) * dur);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="st-lane">
      <span />
      <div
        ref={ref}
        className="st-kfscroll"
        onPointerDown={(e) => {
          if (e.target !== ref.current) return;
          const r = ref.current.getBoundingClientRect();
          onPan(((e.clientX - r.left) / r.width) * dur - (b - a) / 2); // jump there
        }}
      >
        <span className="st-kfscroll-thumb" style={{ left: `${(a / dur) * 100}%`, width: `${((b - a) / dur) * 100}%` }} onPointerDown={drag} />
      </div>
    </div>
  );
}
