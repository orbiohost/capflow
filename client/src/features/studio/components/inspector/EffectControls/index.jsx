'use client';
/*
 * Effect Controls (Premiere style): what was added to one clip, in one scrolling list. Every effect
 * from both systems (clip.effects and clip.gfx) as the same kind of card, then Mask & cutout, then
 * the properties that are animated. The clip's other values (motion, opacity, crop, volume...) have
 * their home in Properties; here they wait in one closed group, "All values", for their stopwatches. With room (or the ◧ button) a mini
 * timeline on the right shows each property's keyframes on the same line as the property.
 *
 * Used by the Effect Controls panel (Basic and Advanced) and, on phones and tablets, inside the
 * Inspector sheet.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { shownName } from '../../../spelling';
import { ArrowLeft, Check, Columns2, Gauge, Maximize2, Minus, MoreHorizontal, Plus, RotateCcw } from 'lucide-react';
import { useOpenStudio as useStudio } from '../../../store';
import { CORNERS, GLASS_DEFAULTS, baseValue, joinScale, setBaseValue, uid } from '../../../model';
import { CLONER_NUMBERS } from '@framity/shared/studio/cloner';
import { useT } from '../../../i18n';
import { EFFECTS, effectDefaults } from '../../../engine/catalog';
import { Popover } from '../../Popover';

const EFFECT_NAME = Object.fromEntries(EFFECTS.map((e) => [e.type, e.name]));
import { GFX_BY_TYPE } from '../../../engine/gfx/effects';
import { openMenu } from '../../ui';
import { SegmentedControl } from '../../../ui-kit';
import { duplicateEffect, moveEffect, removeEffect, resetEffect } from '../../../advanced/comp';
import { EffectsLibrary } from '../../effects/EffectsLibrary';
import { upd, useLocal } from '../common';
import { useWidth } from '../keyframes/KeyframeIcon';
import { DEFAULT_INFLUENCE, applyAssist } from '../keyframes/ease';
import { SWITCHABLE, filterRows, rowAnimated, rowEdited, sectionsFor } from './sections';
import { Lane, Ruler, ScrollBar, same, targetsAt, useTimeView } from './lanes';
import { deleteAt, openKeyframePopover } from './keyframeUi';
import { PropRow, StaticRow } from './rows';
import { MaskSection } from './MaskSection';
import './effectControls.css';
import { findClip, projectTimeOf } from '../../../scope';

const S = useStudio.getState;
const NONE = {};
// hidden unless asked for (the timeline button); 'auto' (older setting): shown from this width
const LANES_MIN_WIDTH = 460;

// copied section (Copy / Paste in a section's ⋯ menu); one per session, like the keyframe clipboard
let clipboard = null;

const MOTION_DEFAULTS = { x: 0, y: 0, scale: 1, scaleY: 1, rotation: 0, ax: 0, ay: 0 };
const FIXED_KEYS = {
  motion: Object.keys(MOTION_DEFAULTS),
  opacity: ['opacity'],
  crop: ['crop.l', 'crop.r', 'crop.t', 'crop.b'],
  volume: ['volume'],
  corners: CORNERS.map((k) => `corner.${k}`),
  glass: Object.keys(GLASS_DEFAULTS).map((k) => `glass.${k}`),
  cloner: Object.keys(CLONER_NUMBERS).map((k) => `clone.${k}`),
};
const FIXED_DEFAULTS = { ...MOTION_DEFAULTS, opacity: 1, 'crop.l': 0, 'crop.r': 0, 'crop.t': 0, 'crop.b': 0, volume: 1,
  ...Object.fromEntries(CORNERS.map((k) => [`corner.${k}`, 0])),
  ...Object.fromEntries(Object.entries(GLASS_DEFAULTS).map(([k, v]) => [`glass.${k}`, v])),
  ...Object.fromEntries(Object.entries(CLONER_NUMBERS).map(([k, n]) => [`clone.${k}`, n.def])),
};

/** Where a section's open / closed state is kept (per clip kind; effects by type). */
const openKey = (sec) => (sec.effect ? `${sec.kind}:${sec.effect.type}` : sec.part === 'animated' ? `animated:${sec.id}` : sec.id);
const openByDefault = (sec) => sec.part === 'animated' || sec.id === 'motion' || sec.id === 'text' || sec.id === 'shape' || !!sec.effect;

/**
 * The panel's order: { added: effects, masks, animated: what moves (and sections switched off, so it
 * shows why), rest: every other value }. A fixed section can be in both of the last two, with
 * different rows; `all` keeps its whole list for Reset and Copy.
 */
function arrange(clip, sections) {
  const out = { added: [], masks: [], animated: [], rest: [] };
  for (const sec of sections) {
    if (sec.effect) out.added.push(sec);
    else if (sec.kind === 'custom') out.masks.push(sec);
    else if (sec.on === false) out.animated.push({ ...sec, part: 'animated' });
    else {
      const moving = sec.rows.filter((r) => rowAnimated(clip, r));
      if (moving.length) out.animated.push({ ...sec, part: 'animated', rows: moving, all: sec.rows });
      const still = sec.rows.filter((r) => !moving.includes(r));
      if (still.length || sec.kind === 'link') out.rest.push({ ...sec, part: 'rest', rows: still, all: sec.rows });
    }
  }
  return out;
}

export function EffectControls({ clip, onBack }) {
  const t = useT();
  const local = useLocal(clip);
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const media = useStudio((s) => (clip.mediaId ? s.doc.media.find((m) => m.id === clip.mediaId) : null));
  const advanced = useStudio((s) => s.prefs.editorMode === 'advanced');
  const opened = useStudio((s) => s.prefs.ecOpen?.[clip.kind]) || NONE;
  const lanesPref = useStudio((s) => s.prefs.ecLanes || 'off');
  const linked = useStudio((s) => s.prefs.kfLinked ?? true);
  const [filter, setFilter] = useState('all');
  // the "+ Add effect" button the popover hangs from (null: closed)
  const [adding, setAdding] = useState(null);
  const closeAdding = useCallback(() => setAdding(null), []);
  useEffect(() => setAdding(null), [clip.id]);
  const [rootRef, width] = useWidth(320);
  const lanesOn = lanesPref === 'on' || (lanesPref === 'auto' && width >= LANES_MIN_WIDTH);
  const tv = useTimeView(clip, fps);
  const sections = useMemo(() => sectionsFor(clip, media), [clip, media]);
  const parts = useMemo(() => arrange(clip, sections), [clip, sections]);
  const rowById = useMemo(() => new Map(sections.flatMap((s) => s.rows.map((r) => [r.id, r]))), [sections]);
  const [picked, setPicked] = useState([]); // [{ row: row id, t }]
  const [forced, setForced] = useState(NONE); // sections opened by a request (ecFocus)
  const [allForced, setAllForced] = useState(false); // "All values" opened by a request
  const [box, setBox] = useState(null);
  const listRef = useRef(null);

  // another part of the editor asked to show a section (the fx badge, "Edit keyframes"...)
  const focus = useStudio((s) => s.ecFocus);
  useEffect(() => {
    if (!focus || focus.clipId !== clip.id) return;
    const sec = focus.section && sections.find((s) => s.id === focus.section);
    if (!sec) return;
    setFilter('all');
    setForced((f) => ({ ...f, [sec.id]: true }));
    // a property and a keyframe time (a double-clicked diamond on the timeline): pick that keyframe
    const row = focus.key && sec.rows.find((r) => r.id === focus.key);
    // a value that isn't animated: in the closed group
    const up = parts.animated.find((s) => s.id === sec.id);
    const inRest = parts.rest.some((s) => s.id === sec.id) && (row ? !up?.rows.includes(row) : !up);
    if (inRest) setAllForced(true);
    if (row && focus.t != null) setPicked([{ row: row.id, t: focus.t }]);
    requestAnimationFrame(() => {
      const list = listRef.current;
      const el = (row && list?.querySelector(`.ec-kf[data-row="${CSS.escape(row.id)}"]`)) || list?.querySelector(`${inRest ? '.ec-all ' : ''}[data-sec="${CSS.escape(sec.id)}"]`);
      el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
  }, [focus?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // picked keyframes that are gone (deleted, undone) are let go
  useEffect(() => {
    const exists = (p) => rowById.get(p.row)?.keys.some((k) => clip.keyframes?.[k]?.some((f) => same(f.t, p.t)));
    if (picked.some((p) => !exists(p))) setPicked((ps) => ps.filter(exists));
  }, [picked, rowById, clip.keyframes]);

  const isOpen = (sec) => filter !== 'all' || forced[sec.id] || (opened[openKey(sec)] ?? openByDefault(sec));
  const toggleOpen = (sec) => {
    const now = isOpen(sec);
    if (forced[sec.id]) setForced((f) => ({ ...f, [sec.id]: false }));
    const all = S().prefs.ecOpen || {};
    S().setPref('ecOpen', { ...all, [clip.kind]: { ...(all[clip.kind] || {}), [openKey(sec)]: !now } });
  };

  // ---- keyframe picking, shortcuts, group moves --------------------------------------------
  const pickedOn = (rowId) => picked.filter((p) => p.row === rowId).map((p) => p.t);
  const togglePick = (rowId, time) => setPicked((ps) => (ps.some((p) => p.row === rowId && same(p.t, time)) ? ps.filter((p) => !(p.row === rowId && same(p.t, time))) : [...ps, { row: rowId, t: time }]));
  const openPopover = (row, time, el) => {
    setPicked([{ row: row.id, t: time }]);
    S().scrubTo(projectTimeOf(clip, time));
    openKeyframePopover(el, { clipId: clip.id, row, t: time, onEditCurve: (ct) => S().openCurves(clip.id, row.id, ct) });
  };

  const live = useRef({});
  live.current = { picked, clip, rowById };
  useEffect(() => {
    const onKey = (e) => {
      const L = live.current;
      if (!L.picked.length) return;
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
      const list = L.picked.map((p) => ({ row: L.rowById.get(p.row), t: p.t })).filter((p) => p.row);
      if (act === 'delete') {
        deleteAt(L.clip, list);
        setPicked([]);
      } else if (act === 'deselect') setPicked([]);
      else upd(L.clip, (c) => {
        const linkedOn = S().prefs.kfLinked ?? true;
        for (const p of list) for (const [k, i] of targetsAt(c.keyframes, p.row.keys, p.t, linkedOn)) applyAssist(c.keyframes[k], i, act, DEFAULT_INFLUENCE);
      });
    };
    // a click anywhere else lets the picked keyframes go (Delete then deletes clips again)
    const onDown = (e) => {
      if (live.current.picked.length && !e.target.closest?.('.ec, .ec-pop')) setPicked([]);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, []);

  /** Move every picked keyframe by dt seconds (from where they were when the drag began). */
  const group = useRef(null);
  const moveGroup = (phase, dt) => {
    if (phase === 'start') {
      const pairs = [];
      for (const p of picked) {
        const row = rowById.get(p.row);
        if (!row) continue;
        for (const [k] of targetsAt(clip.keyframes, row.keys, p.t, linked)) if (!pairs.some(([pk, pt]) => pk === k && same(pt, p.t))) pairs.push([k, p.t]);
      }
      group.current = { keyframes: structuredClone(clip.keyframes), pairs, picked: picked.map((p) => ({ ...p })) };
      S().beginGesture();
      return;
    }
    const g = group.current;
    if (!g) return;
    const ts = g.pairs.map(([, pt]) => pt);
    const d = Math.max(-Math.min(...ts), Math.min(clip.duration - Math.max(...ts), Math.round(dt * fps) / fps));
    upd(clip, (c) => {
      c.keyframes = structuredClone(g.keyframes);
      for (const [k, pt] of g.pairs) {
        const f = c.keyframes[k]?.find((x) => same(x.t, pt));
        if (f) f.t = pt + d;
      }
      // a moved keyframe landing on one that stayed replaces it
      for (const k of Object.keys(c.keyframes)) {
        const list = c.keyframes[k].sort((a, b) => a.t - b.t);
        c.keyframes[k] = list.filter((f, i) => i === list.length - 1 || !same(f.t, list[i + 1].t) || g.pairs.some(([pk, pt]) => pk === k && same(pt + d, f.t)));
      }
    }, 'ec-group');
    if (phase === 'end') {
      setPicked(g.picked.map((p) => ({ row: p.row, t: p.t + d })));
      group.current = null;
      S().endGesture();
    }
  };

  /** Drag on empty lane space: box-select keyframes (Shift adds). A click moves the playhead. */
  const startBox = (e) => {
    const lane = e.target.closest?.('.ec-lane');
    const root = listRef.current;
    if (!lane || !root || e.target.closest('.ec-kf') || e.button !== 0) return;
    const r0 = root.getBoundingClientRect();
    const x0 = e.clientX - r0.left, y0 = e.clientY - r0.top + root.scrollTop;
    const base = e.shiftKey || e.ctrlKey || e.metaKey ? picked : [];
    const touch = e.pointerType === 'touch';
    let moved = false;
    const move = (ev) => {
      if (touch || (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 4)) return;
      moved = true;
      const r = root.getBoundingClientRect();
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top + root.scrollTop;
      const b = { x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0) };
      setBox(b);
      const hits = [];
      for (const el of root.querySelectorAll('.ec-kf[data-row]')) {
        const k = el.getBoundingClientRect();
        const cx = k.left + k.width / 2 - r.left, cy = k.top + k.height / 2 - r.top + root.scrollTop;
        if (cx >= b.x - 4 && cx <= b.x + b.w + 4 && cy >= b.y - 4 && cy <= b.y + b.h + 4) hits.push({ row: el.dataset.row, t: Number(el.dataset.t) });
      }
      setPicked([...base, ...hits.filter((h) => !base.some((m) => m.row === h.row && same(m.t, h.t)))]);
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setBox(null);
      if (moved) return;
      const r = lane.getBoundingClientRect();
      const [a, b] = tv.range;
      S().scrubTo(projectTimeOf(clip, Math.max(0, Math.min(clip.duration, a + ((ev.clientX - r.left) / r.width) * (b - a)))));
      if (!base.length) setPicked([]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const laneFor = (row) => lanesOn && (
    row.keys ? (
      <Lane clip={clip} row={row} range={tv.range} fps={fps} local={local} linked={linked} picked={pickedOn(row.id)}
        onPick={(time) => togglePick(row.id, time)}
        onOpen={(time, el) => openPopover(row, time, el)}
        onGroupDrag={picked.length > 1 ? moveGroup : null} />
    ) : <div className="ec-lane ec-lane-empty" />
  );

  // ---- sections ------------------------------------------------------------------------------
  const canAdd = clip.kind !== 'audio' || advanced;
  const filtered = filter === 'all' ? [] : [...parts.added, ...sections.filter((s) => !s.effect)]
    .map((sec) => ({ ...sec, rows: filterRows(clip, sec.rows, filter), all: sec.rows }))
    .filter((sec) => sec.rows.length);
  const allOpen = allForced || !!opened.all;
  const toggleAll = () => {
    setAllForced(false);
    const all = S().prefs.ecOpen || {};
    S().setPref('ecOpen', { ...all, [clip.kind]: { ...(all[clip.kind] || {}), all: !allOpen } });
  };
  const sectionView = (sec) => (
    <SectionView key={`${sec.part || ''}${sec.id}`} clip={clip} sec={sec} open={isOpen(sec)} onToggle={() => toggleOpen(sec)} lanesOn={lanesOn}>
      {sec.kind === 'link' && <SpeedLink clip={clip} lanesOn={lanesOn} />}
      {sec.kind === 'custom' && <div className="ec-custom-wrap"><MaskSection clip={clip} /></div>}
      {sec.rows.map((row) => (row.static
        ? <StaticRow key={row.id} clip={clip} row={row} section={sec} lane={lanesOn && <div className="ec-lane ec-lane-empty" />} />
        : <PropRow key={row.id} clip={clip} row={row} local={local} lane={laneFor(row)} />))}
    </SectionView>
  );

  return (
    <div ref={rootRef} className="ec" data-lanes={lanesOn || undefined}>
      <div className="ec-bar">
        {onBack && <button type="button" className="ec-icon ec-back" onClick={onBack} title={t('Back')} aria-label={t('Back')}><ArrowLeft className="w-4 h-4" /></button>}
        <span className="ec-clip" title={clip.name || clip.kind}>{clip.name || clip.kind}</span>
        <SegmentedControl size="sm" value={filter} onChange={setFilter} options={[{ value: 'all', label: t('All') }, { value: 'animated', label: t('Animated') }, { value: 'edited', label: t('Edited') }]} />
        <button type="button" className="ec-icon" aria-pressed={lanesOn} onClick={() => S().setPref('ecLanes', lanesOn ? 'off' : 'on')} title={lanesOn ? t('Hide the keyframe timeline') : t('Show the keyframe timeline')} aria-label={t('Keyframe timeline')}>
          <Columns2 className="w-4 h-4" />
        </button>
      </div>

      <div className="ec-list" ref={(el) => { listRef.current = el; tv.wheelRef(el); }} onPointerDown={lanesOn ? startBox : undefined}>
        {lanesOn && (
          <div className="ec-row ec-rulerrow">
            <div className="ec-left ec-zoom">
              <button type="button" className="ec-icon" onClick={() => tv.zoomBy(1.6)} disabled={tv.whole} title={t('Zoom out')} aria-label={t('Zoom out')}><Minus className="w-3 h-3" /></button>
              <button type="button" className="ec-icon" onClick={() => tv.zoomBy(1 / 1.6)} title={t('Zoom in')} aria-label={t('Zoom in')}><Plus className="w-3 h-3" /></button>
              <button type="button" className="ec-icon" onClick={tv.reset} disabled={tv.whole} title={t('Whole clip')} aria-label={t('Whole clip')}><Maximize2 className="w-3 h-3" /></button>
            </div>
            <div className="ec-rulercell">
              <Ruler clip={clip} local={local} range={tv.range} fps={fps} />
              {!tv.whole && <ScrollBar dur={Math.max(1e-3, clip.duration)} range={tv.range} onPan={tv.panTo} />}
            </div>
          </div>
        )}
        {box && <div className="ec-box" style={{ left: box.x, top: box.y, width: box.w, height: box.h }} />}

        {filter !== 'all' ? (
          filtered.length ? filtered.map(sectionView)
            : <p className="ec-note ec-empty">{filter === 'animated' ? t('Nothing is animated yet. Click a stopwatch to start.') : t('Nothing differs from its default yet.')}</p>
        ) : (
          <>
            {parts.added.map(sectionView)}
            {canAdd && (
              <div className="ec-add">
                {!parts.added.length && <span className="ec-none">{t('No effects yet')}</span>}
                <button type="button" className="st-btn sm" aria-expanded={!!adding} onClick={(e) => setAdding(adding ? null : e.currentTarget)}><Plus className="w-3.5 h-3.5" />{t('Add effect')}</button>
              </div>
            )}
            {parts.masks.map(sectionView)}
            {parts.animated.map(sectionView)}
            {parts.rest.length > 0 && (
              <div className="ec-all">
                <div className="ec-row ec-all-head">
                  <div className="ec-left">
                    <button type="button" className="ec-title" aria-expanded={allOpen} onClick={toggleAll} title={t('Every value of the clip, to animate with a stopwatch. To just change them, use Properties.')}>
                      <span className="ec-twirl" aria-hidden="true">▸</span>
                      <span className="truncate">{t('All values')}</span>
                    </button>
                  </div>
                  {lanesOn && <div className="ec-lane ec-lane-head" />}
                </div>
                {allOpen && parts.rest.map(sectionView)}
              </div>
            )}
          </>
        )}
        {adding && (
          <Popover anchor={adding} onClose={closeAdding} label={t('Add effect')}>
            <AppliedStrip clip={clip} />
            <EffectsLibrary popover ids={[clip.id]} onClose={closeAdding} />
          </Popover>
        )}
      </div>
    </div>
  );
}

/* ---- one section ---------------------------------------------------------------------------- */

function SectionView({ clip, sec, open, onToggle, lanesOn, children }) {
  const t = useT();
  const edited = (sec.all || sec.rows).some((r) => rowEdited(clip, r));
  const canSwitch = sec.switch || !!sec.effect;
  const on = sec.effect ? sec.effect.enabled !== false : sec.on !== false;
  const resettable = !!(FIXED_KEYS[sec.id] || sec.effect);
  return (
    <section className="ec-sec" data-sec={sec.id} data-off={!on || undefined}>
      <div className="ec-row ec-head">
        <div className="ec-left">
          {canSwitch ? (
            <button type="button" className="ec-fx" aria-pressed={on} onClick={() => switchSection(clip, sec, !on)} title={on ? t('Turn off') : t('Turn on')} aria-label={`${sec.title}: ${on ? t('on') : t('off')}`}>fx</button>
          ) : <span className="ec-fx ec-fx-none" />}
          <button type="button" className="ec-title" aria-expanded={open} onClick={onToggle}>
            <span className="ec-twirl" aria-hidden="true">▸</span>
            <span className="truncate">{t(sec.title)}</span>
          </button>
          {resettable && edited && <button type="button" className="ec-icon" onClick={() => resetSection(clip, sec)} title={t('Reset')} aria-label={`${t('Reset')} ${sec.title}`}><RotateCcw className="w-3 h-3" /></button>}
          {(resettable || sec.kind === 'fixed') && (
            <button type="button" className="ec-icon" onClick={(e) => sectionMenu(e, clip, sec, t)} title={t('More')} aria-label={`${sec.title}: ${t('More')}`}><MoreHorizontal className="w-3.5 h-3.5" /></button>
          )}
        </div>
        {lanesOn && <div className="ec-lane ec-lane-head" />}
      </div>
      {open && <div className="ec-body">{children}</div>}
    </section>
  );
}

function SpeedLink({ clip, lanesOn }) {
  const t = useT();
  const open = () => {
    if (document.querySelector('.dk-group')) S().showPanel('properties');
    S().setInspectorTab('speed');
  };
  return (
    <div className="ec-row">
      <div className="ec-left">
        <span className="ec-sw"><Gauge className="w-3.5 h-3.5 opacity-60" /></span>
        <span className="ec-name">{t('Speed')}</span>
        <span className="ec-vals"><button type="button" className="ec-pick" onClick={open}>{`${Math.round((clip.speed || 1) * 100)}%${clip.speedRamp ? ` · ${t('ramp')}` : ''}`}</button></span>
        <span className="ec-nav" />
        <span className="ec-reset" />
      </div>
      {lanesOn && <div className="ec-lane ec-lane-empty" />}
    </div>
  );
}

/* ---- section actions -------------------------------------------------------------------------- */

const commitClip = (clip, fn) => S().commit((d) => fn(d, findClip(d, clip.id)), undefined, { clips: [clip.id] });

function switchSection(clip, sec, on) {
  commitClip(clip, (d, c) => {
    if (!c) return;
    if (sec.effect) {
      const e = (sec.kind === 'gfx' ? c.gfx : c.effects)?.find((x) => x.id === sec.effect.id);
      if (e) e.enabled = on;
      return;
    }
    if (!SWITCHABLE.includes(sec.id)) return;
    const list = new Set(c.fxOffSections || []);
    if (on) list.delete(sec.id);
    else list.add(sec.id);
    // empty: no field at all, as in projects saved before sections could be switched off
    if (list.size) c.fxOffSections = [...list];
    else delete c.fxOffSections;
  });
}

function resetSection(clip, sec) {
  commitClip(clip, (d, c) => {
    if (!c) return;
    if (sec.kind === 'gfx') return resetEffect(d, clip.id, sec.effect.id);
    if (sec.kind === 'fx') {
      const e = c.effects.find((x) => x.id === sec.effect.id);
      if (!e) return;
      const fresh = effectDefaults(e.type);
      e.intensity = fresh.intensity;
      e.params = fresh.params;
      delete c.keyframes[`fx.${e.id}`];
      return;
    }
    for (const k of FIXED_KEYS[sec.id] || []) {
      delete c.keyframes[k];
      setBaseValue(c, k, FIXED_DEFAULTS[k]);
    }
    if (sec.id === 'motion') joinScale(c);
    if (sec.id === 'opacity') c.blend = 'normal';
  });
}

function copySection(clip, sec) {
  if (sec.effect) {
    const prefix = sec.kind === 'gfx' ? `gfx.${sec.effect.id}.` : `fx.${sec.effect.id}`;
    const keyframes = Object.fromEntries(Object.entries(clip.keyframes || {}).filter(([k]) => (sec.kind === 'gfx' ? k.startsWith(prefix) : k === prefix)).map(([k, v]) => [k, structuredClone(v)]));
    clipboard = { kind: sec.kind, effect: structuredClone(sec.effect), keyframes };
  } else {
    const keys = (sec.all || sec.rows).flatMap((r) => r.keys || []);
    clipboard = {
      kind: 'fixed', id: sec.id,
      values: Object.fromEntries(keys.map((k) => [k, structuredClone(baseValue(clip, k))])),
      keyframes: Object.fromEntries(keys.filter((k) => clip.keyframes?.[k]?.length).map((k) => [k, structuredClone(clip.keyframes[k])])),
      blend: sec.id === 'opacity' ? clip.blend || 'normal' : undefined,
    };
  }
  S().notify(`Copied ${sec.title}`);
}

const canPaste = (sec) => !!clipboard && (clipboard.kind === 'fixed' ? clipboard.id === sec.id : true);

function pasteSection(clip, sec) {
  const cb = clipboard;
  if (!cb) return;
  commitClip(clip, (d, c) => {
    if (!c) return;
    c.keyframes ||= {};
    if (cb.kind === 'fixed') {
      for (const [k, v] of Object.entries(cb.values)) {
        if (v === undefined) continue;
        setBaseValue(c, k, structuredClone(v));
        delete c.keyframes[k];
      }
      for (const [k, frames] of Object.entries(cb.keyframes)) c.keyframes[k] = structuredClone(frames).filter((f) => f.t <= c.duration + 1e-3);
      if (cb.blend) c.blend = cb.blend;
      return;
    }
    // an effect: added as a new one (its keyframes come along)
    const id = cb.kind === 'gfx' ? Math.random().toString(36).slice(2, 8) : uid('fx_');
    const e = { ...structuredClone(cb.effect), id };
    if (cb.kind === 'gfx') {
      if (c.kind === 'audio' && !GFX_BY_TYPE[e.type]?.audio) return;
      (c.gfx ||= []).push(e);
      for (const [k, frames] of Object.entries(cb.keyframes)) c.keyframes[`gfx.${id}.${k.split('.')[2]}`] = structuredClone(frames);
    } else {
      if (c.kind === 'audio') return;
      c.effects.push(e);
      for (const frames of Object.values(cb.keyframes)) c.keyframes[`fx.${id}`] = structuredClone(frames);
    }
  });
}

function deleteEffect(clip, sec) {
  commitClip(clip, (d, c) => {
    if (!c) return;
    if (sec.kind === 'gfx') return removeEffect(d, clip.id, sec.effect.id);
    c.effects = c.effects.filter((x) => x.id !== sec.effect.id);
    delete c.keyframes[`fx.${sec.effect.id}`];
  });
}

function sectionMenu(e, clip, sec, t) {
  const items = [
    { label: t('Reset'), onClick: () => resetSection(clip, sec), disabled: !(FIXED_KEYS[sec.id] || sec.effect) },
    { label: t('Copy'), onClick: () => copySection(clip, sec) },
    { label: t('Paste'), onClick: () => pasteSection(clip, sec), disabled: !canPaste(sec) },
  ];
  if (sec.kind === 'gfx') {
    const list = clip.gfx || [];
    const i = list.findIndex((x) => x.id === sec.effect.id);
    items.push(
      '-',
      { label: t('Duplicate'), onClick: () => commitClip(clip, (d) => duplicateEffect(d, clip.id, sec.effect.id)) },
      { label: t('Move up'), disabled: i <= 0, onClick: () => commitClip(clip, (d) => moveEffect(d, clip.id, sec.effect.id, -1)) },
      { label: t('Move down'), disabled: i < 0 || i >= list.length - 1, onClick: () => commitClip(clip, (d) => moveEffect(d, clip.id, sec.effect.id, 1)) },
    );
  }
  if (sec.effect) items.push('-', { label: t('Delete'), danger: true, onClick: () => deleteEffect(clip, sec) });
  openMenu(e, items);
}

/** The top of the effects library: what this clip already has . */
function AppliedStrip({ clip }) {
  const t = useT();
  const names = [
    ...(clip.effects || []).map((fx) => [fx.id, EFFECT_NAME[fx.type] || fx.type]),
    ...(clip.gfx || []).map((fx) => [fx.id, shownName(GFX_BY_TYPE[fx.type]?.name) || fx.type]),
  ];
  if (!names.length) return null;
  return (
    <div className="ec-applied">
      <span className="ec-applied-label">{t('On this clip')}</span>
      {names.map(([id, name]) => <span key={id} className="ec-applied-chip"><Check className="w-3 h-3" />{name}</span>)}
    </div>
  );
}
