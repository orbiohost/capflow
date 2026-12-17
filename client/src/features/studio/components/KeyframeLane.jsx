'use client';

/*
 * Basic mode's keyframe lane: opens under a clip's track (the ◆ on a keyframed clip, or the
 * Keyframes button) with one row per animated property and a summary row on top.
 *   click a keyframe: select it and move the playhead there; Shift / Ctrl: add / toggle
 *   drag: retime the selected keyframes (Shift while dragging: snap to the playhead)
 *   drag on an empty row: box-select
 *   right-click: ease (linear / easy ease / in / out / hold), delete, select all
 *   Delete / Backspace: delete the selected keyframes; F9: easy ease; Esc: clear the selection
 */
import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { ANIMATABLE, formatTime } from '../model';
import { useStudio } from '../store';
import { openEffectControls } from '../actions';
import { KeyframeIcon } from './inspector/keyframes/KeyframeIcon';
import { applyAssist, sideKind } from './inspector/keyframes/ease';
import { openMenu } from './ui';

const S = useStudio.getState;
const ROW_H = 20;
const near = (a, b) => Math.abs(a - b) < 1e-4;

export const animatedKeys = (clip) => Object.keys(clip?.keyframes || {}).filter((k) => clip.keyframes[k]?.length && !k.endsWith('.path'));
export const keyframeLaneHeight = (clip) => (animatedKeys(clip).length + 1) * ROW_H + 1;

function labelOf(clip, k) {
  if (k.startsWith('fx.')) return `Effect: ${clip.effects?.find((e) => e.id === k.slice(3))?.type || '?'}`;
  if (k.startsWith('gfx.')) return k.split('.').slice(2).join('.') || k;
  return ANIMATABLE.find((a) => a.key === k)?.label || k;
}

/** The lane. `headerW`: the track header column's width; `zoom`: px per second. */
export function KeyframeLane({ clip, zoom, headerW }) {
  const keys = animatedKeys(clip);
  const sel = useStudio((s) => s.kfLaneSel);
  const fps = useStudio((s) => s.doc.settings.fps || 30);
  const lanesRef = useRef(null);
  const [box, setBox] = useState(null);
  const setSel = (v) => S().setKfLaneSel(v);
  const isSel = (k, t) => sel.some((s) => s.key === k && near(s.t, t));
  // summary row: every keyframe time of the clip
  const allTimes = [...new Set(keys.flatMap((k) => clip.keyframes[k].map((f) => Math.round(f.t * 1e4) / 1e4)))].sort((a, b) => a - b);
  const allAt = (t) => keys.flatMap((k) => (clip.keyframes[k].some((f) => near(f.t, t)) ? [{ key: k, t }] : []));
  const rows = [{ key: null, label: 'All keyframes' }, ...keys.map((k) => ({ key: k, label: labelOf(clip, k) }))];
  const locked = useStudio((s) => !!s.doc.tracks.find((t) => t.id === clip.trackId)?.locked);

  // keyboard, while keyframes here are selected (before the timeline deletes the clip)
  useEffect(() => {
    if (!sel.length) return undefined;
    const onKey = (e) => {
      const tg = e.target;
      if (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable) return;
      let fn = null;
      if (e.code === 'Delete' || e.code === 'Backspace') fn = () => removeKeys(clip, S().kfLaneSel);
      else if (e.code === 'F9') fn = () => easeKeys(clip, S().kfLaneSel, e.shiftKey && (e.ctrlKey || e.metaKey) ? 'easeOut' : e.shiftKey ? 'easeIn' : 'easy');
      else if (e.code === 'Escape') fn = () => setSel([]);
      if (!fn) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fn();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sel.length, clip]);

  const xOf = (t) => (clip.start + t) * zoom;

  /** Pointer down on a keyframe (k = null: the summary row, all properties at that time). */
  const onKeyDown = (e, k, t) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const mine = k ? [{ key: k, t }] : allAt(t);
    const already = mine.every((m) => isSel(m.key, m.t));
    const toggle = e.ctrlKey || e.metaKey;
    let next;
    if (e.shiftKey) next = [...sel, ...mine.filter((m) => !isSel(m.key, m.t))];
    else if (toggle) next = already ? sel.filter((s) => !mine.some((m) => m.key === s.key && near(m.t, s.t))) : [...sel, ...mine];
    else next = already ? sel : mine;
    setSel(next);
    S().setPlaying(false);
    S().setTime(clip.start + t);
    if (locked || toggle) return;
    // drag to retime the selection
    const x0 = e.clientX;
    const picked = next;
    const minT = Math.min(...picked.map((p) => p.t)), maxT = Math.max(...picked.map((p) => p.t));
    let applied = 0, started = false;
    const move = (ev) => {
      if (!started && Math.abs(ev.clientX - x0) < 3) return;
      if (!started) S().checkpoint();
      started = true;
      let d = Math.round(((ev.clientX - x0) / zoom) * fps) / fps;
      if (ev.shiftKey) d = S().time - clip.start - t;
      d = Math.max(-minT, Math.min(clip.duration - maxT, d));
      if (near(d, applied)) return;
      S().mutate((doc) => {
        const c = doc.clips.find((x) => x.id === clip.id);
        if (!c) return;
        const moving = picked.map((p) => ({ p, f: c.keyframes[p.key]?.find((f) => near(f.t, p.t + applied)) })).filter((m) => m.f);
        const ids = new Set(moving.map((m) => m.f));
        for (const { p, f } of moving) {
          f.t = p.t + d;
          // a keyframe landing on another of the same property replaces it
          c.keyframes[p.key] = c.keyframes[p.key].filter((o) => ids.has(o) || !near(o.t, f.t));
        }
        for (const p of picked) c.keyframes[p.key]?.sort((a, b) => a.t - b.t);
      }, { clips: [clip.id] });
      applied = d;
      S().setKfLaneSel(picked.map((p) => ({ key: p.key, t: p.t + d })));
      S().setTime(clip.start + t + d);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  /** Empty lane: box-select (Shift / Ctrl adds); a click clears the selection and seeks. */
  const onLaneDown = (e) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const r = lanesRef.current.getBoundingClientRect();
    const x0 = e.clientX - r.left, y0 = e.clientY - r.top;
    const base = e.shiftKey || e.ctrlKey || e.metaKey ? sel : [];
    let moved = false;
    const move = (ev) => {
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (!moved && Math.hypot(x1 - x0, y1 - y0) < 4) return;
      moved = true;
      const bx = Math.min(x0, x1), by = Math.min(y0, y1), bw = Math.abs(x1 - x0), bh = Math.abs(y1 - y0);
      setBox({ x: bx, y: by, w: bw, h: bh });
      const hit = [];
      rows.forEach((row, ri) => {
        const cy = ri * ROW_H + ROW_H / 2;
        if (cy < by - 5 || cy > by + bh + 5) return;
        const times = row.key ? clip.keyframes[row.key].map((f) => f.t) : allTimes;
        for (const t of times) {
          const x = xOf(t);
          if (x < bx - 5 || x > bx + bw + 5) continue;
          for (const m of row.key ? [{ key: row.key, t }] : allAt(t)) if (!hit.some((h) => h.key === m.key && near(h.t, m.t))) hit.push(m);
        }
      });
      setSel([...base, ...hit.filter((m) => !base.some((s) => s.key === m.key && near(s.t, m.t)))]);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setBox(null);
      if (!moved) {
        setSel(base);
        S().setPlaying(false);
        S().scrubTo(Math.max(0, x0 / zoom));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const menu = (e) => {
    e.preventDefault();
    const list = S().kfLaneSel;
    const has = list.length > 0;
    openMenu(e, [
      { label: 'Linear', disabled: !has || locked, onClick: () => easeKeys(clip, list, 'linear') },
      { label: 'Easy ease', shortcut: 'F9', disabled: !has || locked, onClick: () => easeKeys(clip, list, 'easy') },
      { label: 'Ease in', shortcut: 'Shift+F9', disabled: !has || locked, onClick: () => easeKeys(clip, list, 'easeIn') },
      { label: 'Ease out', shortcut: 'Ctrl+Shift+F9', disabled: !has || locked, onClick: () => easeKeys(clip, list, 'easeOut') },
      { label: 'Hold', disabled: !has || locked, onClick: () => easeKeys(clip, list, 'hold') },
      '-',
      { label: 'Select all keyframes', onClick: () => setSel(keys.flatMap((k) => clip.keyframes[k].map((f) => ({ key: k, t: f.t })))) },
      { label: `Delete ${list.length > 1 ? `${list.length} keyframes` : 'keyframe'}`, shortcut: 'Del', disabled: !has || locked, onClick: () => removeKeys(clip, list) },
      '-',
      { label: 'Edit in Effect Controls', onClick: () => openEffectControls(clip.id) },
    ]);
  };

  const diamond = (k, t, frames, i) => {
    const selected = k ? isSel(k, t) : allAt(t).every((m) => isSel(m.key, m.t));
    return (
      <span key={`${k || 'all'}${t}`} className="st-kfl-key" data-sel={selected || undefined} style={{ left: xOf(t) - 6 }}
        title={`${k ? labelOf(clip, k) : 'All properties'} · ${formatTime(clip.start + t, fps)}`}
        onPointerDown={(e) => onKeyDown(e, k, t)}>
        <KeyframeIcon inKind={frames ? sideKind(frames, i, 'in') : null} outKind={frames ? sideKind(frames, i, 'out') : null} selected={selected} size={k ? 11 : 12} />
      </span>
    );
  };

  return (
    <div className="st-kfl flex" style={{ height: rows.length * ROW_H + 1 }} onContextMenu={menu}>
      <div className="st-kfl-head sticky left-0 z-20 shrink-0" style={{ width: headerW }}>
        {rows.map((row, i) => (
          <div key={row.key || 'all'} className="st-kfl-label" style={{ height: ROW_H }} data-all={!row.key || undefined}>
            <span className="truncate">{row.label}</span>
            {i === 0 && (
              <button type="button" title="Close the keyframe lane" aria-label="Close the keyframe lane" onClick={() => S().setKfLane(null)}>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        ))}
      </div>
      <div ref={lanesRef} className="relative flex-1" onPointerDown={onLaneDown}>
        <div className="st-kfl-span" style={{ left: clip.start * zoom, width: clip.duration * zoom }} />
        {rows.map((row, ri) => (
          <div key={row.key || 'all'} className="st-kfl-row" style={{ top: ri * ROW_H, height: ROW_H }}>
            {row.key ? clip.keyframes[row.key].map((f, i, arr) => diamond(row.key, f.t, arr, i)) : allTimes.map((t) => diamond(null, t, null, 0))}
          </div>
        ))}
        {box && <div className="absolute z-30 pointer-events-none" style={{ left: box.x, top: box.y, width: box.w, height: box.h, border: '1px solid var(--s-accent)', background: 'var(--s-accent-soft)' }} />}
      </div>
    </div>
  );
}

function removeKeys(clip, list) {
  if (!list.length) return;
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === clip.id);
    if (!c) return;
    for (const p of list) {
      if (!c.keyframes[p.key]) continue;
      c.keyframes[p.key] = c.keyframes[p.key].filter((f) => !near(f.t, p.t));
      if (!c.keyframes[p.key].length) delete c.keyframes[p.key];
    }
  });
  S().setKfLaneSel([]);
}

function easeKeys(clip, list, mode) {
  if (!list.length) return;
  S().commit((d) => {
    const c = d.clips.find((x) => x.id === clip.id);
    for (const p of list) {
      const frames = c?.keyframes[p.key];
      const i = frames ? frames.findIndex((f) => near(f.t, p.t)) : -1;
      if (i >= 0) applyAssist(frames, i, mode);
    }
  });
}
