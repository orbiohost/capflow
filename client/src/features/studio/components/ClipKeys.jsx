'use client';

/*
 * Keyframes on the timeline's clips (detailed editing lives in Effect Controls):
 *   KeyRow     one thin row of diamonds along a clip's bottom edge, drawn in ONE canvas. Keyframes
 *              closer than 8px share a diamond with a count. Click: pick + move the playhead; drag:
 *              retime; right-click: ease / delete / curves / Effect Controls; double-click: Effect Controls.
 *   KeyMark    the tiny ◆ in the header of a keyframed clip whose row isn't shown
 *   ValueLine  "Show on clip": one property's value as a line over the clip; drag a point up / down,
 *              Ctrl+click the line to add one
 *   PhoneKeys  phones: ◆ next to Play (keyframe the clip's Motion at the playhead), previous / next
 */
import { memo, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ChevronLeft, ChevronRight, Diamond, Spline } from 'lucide-react';
import { hasAudio, keyOnPath, scaleSplit, valueAt } from '../model';
import { useOpenStudio as useStudio } from '../store';
import { openEffectControls, playback } from '../actions';
import { useT } from '../i18n';
import { openMenu } from './ui';
import { useDrawWindow } from './timeline-media';
import { applyAssist } from './inspector/keyframes/ease';
import { ASSISTS } from './inspector/EffectControls/keyframeUi';
import { rowOfKey } from './inspector/EffectControls/sections';

const S = useStudio.getState;
const NONE = [];
const near = (a, b) => Math.abs(a - b) < 1e-4;
const coarse = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

/** Height of the diamond row (px): taller on touch screens, for a finger. */
export const KEY_ROW_H = coarse() ? 18 : 11;
const MERGE_PX = 8;

/** The clip's animated properties (mask paths are drawn on the mask, not here). */
export const animatedKeys = (clip) => Object.keys(clip?.keyframes || {}).filter((k) => clip.keyframes[k]?.length && !/^mask\..*\.path$/.test(k));

/** Every keyframe time of a clip (clip-local seconds), sorted, without repeats. */
export function keyTimes(clip) {
  const out = [];
  for (const k of animatedKeys(clip)) for (const f of clip.keyframes[k]) out.push(f.t);
  out.sort((a, b) => a - b);
  return out.filter((t, i) => i === 0 || !near(t, out[i - 1]));
}

/** Times grouped so each group spans less than `gap` px: [{ x, times }]. */
export function keyGroups(times, zoom, gap = MERGE_PX) {
  const groups = [];
  for (const t of times) {
    const last = groups[groups.length - 1];
    if (last && (t - last.times[0]) * zoom < gap) last.times.push(t); // a diamond spans under `gap` px, so it stays where its keys are
    else groups.push({ times: [t] });
  }
  for (const g of groups) g.x = ((g.times[0] + g.times[g.times.length - 1]) / 2) * zoom;
  return groups;
}

// ---- edits on every property keyed at some times ------------------------------------------------

/** All keys of the clip with a keyframe at one of `times` (mask paths included, so they move along). */
const keysAt = (c, times) => Object.keys(c.keyframes || {}).filter((k) => c.keyframes[k]?.some((f) => times.some((t) => near(f.t, t))));

export function easeTimes(clipId, times, mode) {
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === clipId);
    if (!c) return;
    for (const k of keysAt(c, times)) {
      const frames = c.keyframes[k];
      for (const t of times) {
        const i = frames.findIndex((f) => near(f.t, t));
        if (i >= 0) applyAssist(frames, i, mode);
      }
    }
  }, undefined, { clips: [clipId] });
}

export function deleteTimes(clipId, times) {
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === clipId);
    if (!c) return;
    for (const k of keysAt(c, times)) {
      c.keyframes[k] = c.keyframes[k].filter((f) => !times.some((t) => near(f.t, t)));
      if (!c.keyframes[k].length) delete c.keyframes[k];
    }
  }, undefined, { clips: [clipId] });
  S().setKfPick(null);
}

/** Effect Controls, on the property keyed first at `t` (that keyframe picked). */
export function openKeyInControls(clip, t) {
  const doc = S().doc;
  const key = animatedKeys(clip).find((k) => clip.keyframes[k].some((f) => near(f.t, t)));
  const media = doc.media.find((m) => m.id === clip.mediaId);
  const at = key && rowOfKey(clip, media, key);
  openEffectControls(clip.id, at?.section, at?.row, t);
}

/** The Curve window, on the property keyed first at `t` (that keyframe picked). */
export function openKeyInCurves(clip, t) {
  const key = animatedKeys(clip).find((k) => clip.keyframes[k].some((f) => near(f.t, t)));
  const media = S().doc.media.find((m) => m.id === clip.mediaId);
  S().openCurves(clip.id, (key && rowOfKey(clip, media, key)?.row) || null, t);
}

// ---- the diamond row ------------------------------------------------------------------------------

export const KeyRow = memo(function KeyRow({ clip, zoom, width, left, locked, onEdge }) {
  const ref = useRef(null);
  const win = useDrawWindow(left, width);
  const picked = useStudio((s) => (s.kfPick?.clipId === clip.id ? s.kfPick.times : NONE));
  const theme = useStudio((s) => s.prefs.theme);
  const fps = useStudio((s) => s.doc.settings.fps || 30);
  const groups = useMemo(() => keyGroups(keyTimes(clip), zoom), [clip.keyframes, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    const c = ref.current;
    if (!c || !win) return;
    const [x0, x1] = win;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = x1 - x0;
    c.width = Math.ceil(w * dpr);
    c.height = Math.ceil(KEY_ROW_H * dpr);
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, KEY_ROW_H);
    const css = getComputedStyle(c);
    const off = css.getPropertyValue('--kf').trim() || '#c9c9c9';
    const on = css.getPropertyValue('--kf-selected').trim() || '#2d8ceb';
    const cy = KEY_ROW_H / 2;
    ctx.font = '600 8px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const g of groups) {
      const x = g.x - x0;
      if (x < -12 || x > w + 12) continue;
      const sel = g.times.some((t) => picked.some((p) => near(p, t)));
      const r = g.times.length > 1 ? 4.5 : 3.5;
      ctx.beginPath();
      ctx.moveTo(x, cy - r);
      ctx.lineTo(x + r, cy);
      ctx.lineTo(x, cy + r);
      ctx.lineTo(x - r, cy);
      ctx.closePath();
      ctx.fillStyle = sel ? on : off;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(0,0,0,.75)';
      ctx.stroke();
      if (g.times.length > 1) {
        ctx.fillStyle = sel ? on : off;
        ctx.fillText(String(g.times.length), x + r + 2, cy + 0.5);
      }
    }
  }, [groups, picked, win, theme]);

  // Delete / F9 / Esc while keyframes of this clip are picked (before the timeline deletes the clip)
  useEffect(() => {
    if (!picked.length) return undefined;
    const onKey = (e) => {
      const tg = e.target;
      if (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable) return;
      const times = S().kfPick?.clipId === clip.id ? S().kfPick.times : [];
      if (!times.length) return;
      let fn = null;
      if (!locked && (e.code === 'Delete' || e.code === 'Backspace')) fn = () => deleteTimes(clip.id, times);
      else if (!locked && e.code === 'F9') fn = () => easeTimes(clip.id, times, e.shiftKey && (e.ctrlKey || e.metaKey) ? 'easeOut' : e.shiftKey ? 'easeIn' : 'easy');
      else if (e.code === 'Escape') fn = () => S().setKfPick(null);
      if (!fn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fn();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [picked.length, clip.id, locked]);

  if (!win) return null;

  /** The group under the pointer, or null (the event then goes on to the clip). */
  const hit = (e) => {
    const r = ref.current.getBoundingClientRect();
    const x = e.clientX - r.left + win[0];
    const reach = e.pointerType === 'touch' || coarse() ? 11 : 6;
    let best = null;
    for (const g of groups) if (Math.abs(g.x - x) <= reach && (!best || Math.abs(g.x - x) < Math.abs(best.x - x))) best = g;
    return best;
  };

  const pick = (g) => {
    const st = S();
    if (!st.selection.includes(clip.id)) st.select([clip.id]);
    st.setKfPick({ clipId: clip.id, times: g.times });
    st.setPlaying(false);
    st.setTime(clip.start + g.times[0]);
  };

  const onPointerDown = (e) => {
    const g = hit(e);
    if (!g) {
      // the row sits over the clip's trim handles: its ends still trim
      const x = e.clientX - ref.current.getBoundingClientRect().left + win[0];
      const edge = e.pointerType === 'touch' || coarse() ? 14 : 8;
      const mode = x < edge ? 'trim-start' : x > width - edge ? 'trim-end' : null;
      if (mode && onEdge) onEdge(e, mode);
      return;
    }
    e.stopPropagation();
    if (e.button !== 0) return;
    e.preventDefault();
    pick(g);
    if (locked) return;
    // drag: retime every keyframe at these times (one undo step)
    const x0 = e.clientX;
    const times = g.times;
    const minT = times[0], maxT = times[times.length - 1];
    let applied = 0, started = false;
    const move = (ev) => {
      if (!started && Math.abs(ev.clientX - x0) < 3) return;
      if (!started) S().checkpoint();
      started = true;
      let d = Math.round(((ev.clientX - x0) / zoom) * fps) / fps;
      d = Math.max(-minT, Math.min(clip.duration - maxT, d));
      if (near(d, applied)) return;
      const from = applied;
      S().mutate((doc) => {
        const c = doc.clips.find((x) => x.id === clip.id);
        if (!c) return;
        for (const k of keysAt(c, times.map((t) => t + from))) {
          const moving = new Set();
          for (const f of c.keyframes[k]) if (times.some((t) => near(f.t, t + from))) moving.add(f);
          for (const f of moving) f.t = Math.max(0, Math.min(c.duration, f.t - from + d));
          // a keyframe landing on another of the same property replaces it
          c.keyframes[k] = c.keyframes[k].filter((o) => moving.has(o) || ![...moving].some((m) => near(m.t, o.t)));
          c.keyframes[k].sort((a, b) => a.t - b.t);
        }
      }, { clips: [clip.id] });
      applied = d;
      S().setKfPick({ clipId: clip.id, times: times.map((t) => t + d) });
      S().setTime(clip.start + minT + d);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const onContextMenu = (e) => {
    const g = hit(e);
    if (!g) return;
    e.preventDefault();
    e.stopPropagation();
    pick(g);
    const n = g.times.length;
    openMenu(e, [
      ...ASSISTS.map(([mode, label]) => ({ label, disabled: locked, onClick: () => easeTimes(clip.id, g.times, mode) })),
      '-',
      { label: n > 1 ? `Delete ${n} keyframes` : 'Delete keyframe', shortcut: 'Del', danger: true, disabled: locked, onClick: () => deleteTimes(clip.id, g.times) },
      '-',
      { label: 'Edit curves…', onClick: () => openKeyInCurves(clip, g.times[0]) },
      { label: 'Open in Effect Controls', onClick: () => openKeyInControls(clip, g.times[0]) },
    ]);
  };

  const onDoubleClick = (e) => {
    const g = hit(e);
    if (!g) return;
    e.stopPropagation();
    openKeyInControls(clip, g.times[0]);
  };

  return (
    <canvas ref={ref} className="st-keyrow" style={{ left: win[0], width: win[1] - win[0], height: KEY_ROW_H }}
      onPointerDown={onPointerDown} onContextMenu={onContextMenu} onDoubleClick={onDoubleClick} />
  );
});

/** The tiny ◆ in the header of a keyframed clip whose diamond row is hidden. */
export function KeyMark() {
  return <span className="st-kfmark" aria-hidden="true">◆</span>;
}

// ---- the value line ("Show on clip") --------------------------------------------------------------

/** What "Show on clip" offers: keys, the range the line spans at least, and the allowed values. */
export const LINE_PROPS = [
  { id: 'opacity', label: 'Opacity', keys: ['opacity'], span: [0, 1], clamp: [0, 1], visual: true },
  { id: 'scale', label: 'Scale', keys: ['scale'], span: [0, 2], clamp: [0.05, 5], visual: true },
  { id: 'position', label: 'Position', keys: ['x', 'y'], span: [-1, 1], clamp: [-5, 5], visual: true },
  { id: 'rotation', label: 'Rotation', keys: ['rotation'], span: [-180, 180], clamp: [-3600, 3600], visual: true },
  { id: 'volume', label: 'Volume', keys: ['volume'], span: [0, 2], clamp: [0, 4], audio: true },
];

const SCALE_XY = { ...LINE_PROPS[1], keys: ['scale', 'scaleY'] };

/** The "Show on clip" choices for a clip. */
export function lineChoices(clip, media) {
  return LINE_PROPS.filter((p) => (p.audio ? hasAudio(clip, media) && !clip.audioDetached : clip.kind !== 'audio'));
}

export const ValueLine = memo(function ValueLine({ clip, prop, zoom, width, top, height, locked }) {
  const found = LINE_PROPS.find((p) => p.id === prop);
  const spec = prop === 'scale' && scaleSplit(clip) ? SCALE_XY : found;
  const frozen = useRef(null); // the range during a drag, so the line doesn't rescale under the pointer
  const range = useMemo(() => {
    if (!spec) return [0, 1];
    let [lo, hi] = spec.span;
    for (const k of spec.keys) {
      const fs = clip.keyframes?.[k];
      const vals = fs?.length ? fs.map((f) => f.v) : [valueAt(clip, k, 0)];
      for (const v of vals) if (typeof v === 'number') (lo = Math.min(lo, v)), (hi = Math.max(hi, v));
    }
    return [lo, hi];
  }, [clip, spec]);
  if (!spec || height < 12 || width < 8) return null;
  const [lo, hi] = frozen.current || range;
  const pad = 3;
  const yOf = (v) => pad + (1 - (v - lo) / (hi - lo || 1)) * (height - pad * 2);
  const vOf = (y) => lo + (1 - (y - pad) / (height - pad * 2)) * (hi - lo);
  const n = Math.max(2, Math.min(240, Math.round(width / 6)));

  const lines = spec.keys.map((k, li) => {
    const frames = clip.keyframes?.[k] || [];
    const ts = [];
    for (let i = 0; i <= n; i++) ts.push((i / n) * clip.duration);
    for (const f of frames) ts.push(f.t);
    ts.sort((a, b) => a - b);
    const d = ts.map((t, i) => `${i ? 'L' : 'M'}${(t * zoom).toFixed(1)} ${yOf(valueAt(clip, k, t)).toFixed(1)}`).join('');
    return { k, d, frames, dashed: li > 0 };
  });

  const dragPoint = (e, k, t) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    S().setPlaying(false);
    S().setTime(clip.start + t);
    if (locked) return;
    const svg = e.currentTarget.ownerSVGElement;
    const top0 = svg.getBoundingClientRect().top;
    frozen.current = [lo, hi];
    let started = false;
    const move = (ev) => {
      if (!started) S().checkpoint();
      started = true;
      const v = Math.max(spec.clamp[0], Math.min(spec.clamp[1], vOf(ev.clientY - top0)));
      S().mutate((doc) => {
        const c = doc.clips.find((x) => x.id === clip.id);
        const f = c?.keyframes?.[k]?.find((x) => near(x.t, t));
        if (f) f.v = v;
      }, { clips: [clip.id], frame: `vline:${clip.id}` });
    };
    const up = () => {
      frozen.current = null;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      S().flushEdits();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // Ctrl+click the line: a point there, at the value the line already has
  const addPoint = (e, k) => {
    if (e.button !== 0 || !(e.ctrlKey || e.metaKey) || locked) return;
    e.stopPropagation();
    e.preventDefault();
    const r = e.currentTarget.ownerSVGElement.getBoundingClientRect();
    const fps = S().doc.settings.fps || 30;
    const t = Math.max(0, Math.min(clip.duration, Math.round(((e.clientX - r.left) / zoom) * fps) / fps));
    S().commit((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (!c) return;
      const frames = (c.keyframes[k] ||= []);
      if (frames.some((f) => Math.abs(f.t - t) < 1 / 60)) return;
      if (keyOnPath(c, k, t, 'easeInOut')) return;
      frames.push({ t, v: valueAt(c, k, t), ease: 'easeInOut' });
      frames.sort((a, b) => a.t - b.t);
    }, undefined, { clips: [clip.id] });
  };

  const big = coarse();
  return (
    <svg className="st-vline" style={{ top }} width={width} height={height}>
      {lines.map(({ k, d, frames, dashed }) => (
        <g key={k}>
          <path d={d} className="st-vline-hit" onPointerDown={(e) => addPoint(e, k)} />
          <path d={d} className="st-vline-path" strokeDasharray={dashed ? '4 3' : undefined} />
          {frames.map((f) => (
            <circle key={f.t} cx={f.t * zoom} cy={yOf(f.v)} r={big ? 6 : 3.5} className="st-vline-pt" onPointerDown={(e) => dragPoint(e, k, f.t)}>
              <title>{`${spec.label}${spec.keys.length > 1 ? ` ${k.toUpperCase()}` : ''}`}</title>
            </circle>
          ))}
        </g>
      ))}
      <text x={4} y={height - 4} className="st-vline-label">{spec.label}</text>
    </svg>
  );
});

// ---- phones: keyframe the Motion at the playhead ------------------------------------------------

const MOTION_KEYS = ['x', 'y', 'scale', 'scaleY', 'rotation'];
const VISUAL = (c) => c && c.kind !== 'audio';
const selectedClip = (s) => {
  const id = s.selection[s.selection.length - 1];
  return id ? s.doc?.clips.find((c) => c.id === id) || null : null;
};
const motionKeyAt = (clip, lt) => MOTION_KEYS.some((k) => clip.keyframes?.[k]?.some((f) => Math.abs(f.t - lt) < 1 / 60));

/** ◆ (add / remove a Motion keyframe at the playhead) with previous / next keyframe arrows. */
/** only: 'toggle' just the ◆, 'steps' the rest, and only once the clip has keyframes. */
export function PhoneKeys({ only }) {
  const t = useT();
  const clip = useStudio((s) => {
    const c = selectedClip(s);
    return VISUAL(c) ? c : null;
  });
  // booleans only, so playback doesn't re-render this every frame
  const inside = useStudio((s) => !!clip && s.time >= clip.start - 1e-6 && s.time <= clip.start + clip.duration + 1e-6);
  const on = useStudio((s) => !!clip && motionKeyAt(clip, s.time - clip.start));
  const times = useMemo(() => (clip ? keyTimes(clip) : NONE), [clip]);
  const hasPrev = useStudio((s) => !!clip && times.some((x) => x < s.time - clip.start - 1e-3));
  const hasNext = useStudio((s) => !!clip && times.some((x) => x > s.time - clip.start + 1e-3));
  const lt = () => S().time - clip.start;
  const toggle = () => {
    if (!clip || !inside) return;
    const at = Math.max(0, Math.min(clip.duration, lt()));
    S().commit((d) => {
      const c = d.clips.find((x) => x.id === clip.id);
      if (!c) return;
      const had = motionKeyAt(c, at);
      for (const k of MOTION_KEYS) {
        if (had) {
          if (!c.keyframes[k]) continue;
          c.keyframes[k] = c.keyframes[k].filter((f) => Math.abs(f.t - at) >= 1 / 60);
          if (!c.keyframes[k].length) delete c.keyframes[k];
        } else {
          if (k === 'scaleY' && !scaleSplit(c)) continue;
          const frames = (c.keyframes[k] ||= []);
          if (keyOnPath(c, k, at, 'easeInOut') || frames.some((f) => Math.abs(f.t - at) < 1 / 60)) continue;
          frames.push({ t: at, v: valueAt(c, k, at), ease: 'easeInOut' });
          frames.sort((a, b) => a.t - b.t);
        }
      }
    }, undefined, { clips: [clip.id] });
  };
  // phones have no F9 / Alt+K: the 〰 button gives the ease of the key here, the curves and the diamond row
  const easeMenu = (e) => {
    if (!clip) return;
    const now = lt();
    const here = times.find((x) => Math.abs(x - now) < 1 / 60);
    const st = S();
    const track = st.doc.tracks.find((tr) => tr.id === clip.trackId);
    const locked = clip.locked || track?.locked;
    const r = e.currentTarget.getBoundingClientRect();
    const rowOn = st.kfOpen[clip.id] ?? ((st.prefs.kfShow || 'selected') !== 'off');
    openMenu({ preventDefault() {}, stopPropagation() {}, clientX: r.left, clientY: r.bottom + 4 }, [
      ...(here == null
        ? [{ label: t('Move the playhead onto a keyframe to ease it'), disabled: true }]
        : ASSISTS.map(([mode, label]) => ({ label, disabled: locked, onClick: () => easeTimes(clip.id, [here], mode) }))),
      '-',
      { label: t('Edit curves…'), disabled: !times.length, onClick: () => openKeyInCurves(clip, here ?? times.find((x) => x > now) ?? times[times.length - 1]) },
      { label: rowOn ? t('Hide keyframes on the timeline') : t('Show keyframes on the timeline'), onClick: () => st.setKfOpen(clip.id, !rowOn) },
    ]);
  };
  const go = (dir) => {
    if (!clip) return;
    const now = lt();
    const next = dir < 0 ? [...times].reverse().find((x) => x < now - 1e-3) : times.find((x) => x > now + 1e-3);
    if (next != null) playback.seek(clip.start + next);
  };
  if (only === 'toggle') {
    return (
      <button type="button" className="m-ctl-btn st-kfbtn" aria-pressed={on} aria-label={t('Keyframe')} disabled={!clip || !inside} onClick={toggle}>
        <Diamond className="w-[18px] h-[18px]" fill={on ? 'currentColor' : 'none'} />
      </button>
    );
  }
  if (only === 'steps' && !times.length) return null;
  return (
    <div className="st-htools st-only-sm" role="group" aria-label={t('Keyframes')}>
      <button type="button" className="st-htool" aria-label={t('Previous keyframe')} title={t('Previous keyframe')} disabled={!hasPrev} onClick={() => go(-1)}><ChevronLeft className="w-4 h-4" /></button>
      {!only && <button type="button" className="st-htool st-kfbtn" aria-pressed={on} aria-label={t('Keyframe')} title={clip ? t('Add or remove a Motion keyframe here') : t('Select a clip first')} disabled={!clip || !inside} onClick={toggle}>
        <Diamond className="w-4 h-4" fill={on ? 'currentColor' : 'none'} />
      </button>}
      <button type="button" className="st-htool" aria-label={t('Next keyframe')} title={t('Next keyframe')} disabled={!hasNext} onClick={() => go(1)}><ChevronRight className="w-4 h-4" /></button>
      <button type="button" className="st-htool" aria-label={t('Ease and curves')} title={t('Ease, curves and the keyframe row')} disabled={!clip || !times.length} onClick={easeMenu}
        onContextMenu={(e) => (e.preventDefault(), easeMenu(e))}><Spline className="w-4 h-4" /></button>
    </div>
  );
}
