'use client';

/*
 * The Curve window (Resolve's curve editor, as a floating window): a clip's keyframed properties
 * as value or speed curves, with bezier handles. Opened from the 〰 on a timeline clip, from a
 * keyframe's "Edit curve" in Effect Controls, or from the diamonds' right-click menu.
 *
 *   left   the animated properties: tick to show, each in its own colour
 *   top    Value / Speed, the ease buttons (on the selected keyframes), presets, values, fit, delete
 *   graph  see CurveGraph
 *
 * Desktop: drag the title bar to move it, the corner to resize; both are remembered.
 * Phones: a panel docked to the bottom of the screen.
 * Keys while it has focus: F9 / Shift+F9 / Ctrl+Shift+F9 ease, S smooth, L linear,
 * Ctrl+Alt+H hold, T values, F fit, Ctrl+A select all, Delete, Space play, Esc close.
 */
import { useBack } from '../../mobile/back';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { useStudio } from '../../store';
import { playback, edit } from '../../actions';
import { useT } from '../../i18n';
import { compAt, commitComp } from '../../advanced/comp';
import { KeyVelocityDialog } from '../../advanced/KeyVelocity';
import { openMenu } from '../ui';
import { SegmentedControl } from '../../ui-kit';
import { useLocal } from '../inspector/common';
import { sectionsFor } from '../inspector/EffectControls/sections';
import { ASSISTS } from '../inspector/EffectControls/keyframeUi';
import { KeyframeIcon } from '../inspector/keyframes/KeyframeIcon';
import { EasePresets } from '../inspector/keyframes/EaseCurve';
import { applyAssist, assistOf } from '../inspector/keyframes/ease';
import { CurveGraph, clampView, sameT } from './CurveGraph';
import './curves.css';

const S = useStudio.getState;
const COLORS = ['#ff6b6b', '#4cd964', '#5ab0ff', '#ffd60a', '#c084fc', '#fb923c', '#2dd4bf', '#f472b6'];
const MIN_W = 420, MIN_H = 240;

export function CurveWindowHost() {
  const req = useStudio((s) => s.curves);
  if (!req) return null;
  return <CurveWindow key={`${req.clipId}:${(req.path || []).join('/')}`} req={req} />;
}

/** The clip the window edits, from the composition it lives in. */
function useCurveClip(req) {
  const doc = useStudio((s) => s.doc);
  return useMemo(() => {
    if (!doc) return { clip: null, media: null };
    const clip = compAt(doc, req.path || []).clips.find((c) => c.id === req.clipId) || null;
    return { clip, media: clip && doc.media.find((m) => m.id === clip.mediaId) };
  }, [doc, req.path, req.clipId]);
}

/** The clip's animated number properties, as graph items (rows of Effect Controls, one per key). */
function itemsFor(clip, media) {
  const out = [];
  if (!clip) return out;
  for (const sec of sectionsFor(clip, media)) {
    for (const row of sec.rows) {
      if (row.static || row.paint || !row.keys) continue;
      row.keys.forEach((k, n) => {
        const fr = clip.keyframes?.[k];
        if (!fr?.length || typeof fr[0].v !== 'number') return;
        const unit = { scale: row.unit?.scale ?? 1, suffix: row.unit?.suffix ?? '' };
        out.push({
          k, row, unit,
          label: row.axes ? `${row.label} ${row.axes[n]}` : row.label,
          section: sec.title,
          // one y scale per group: Position X / Y share theirs, the four crop edges theirs
          group: `${unit.scale}|${unit.suffix}|${sec.kind === 'fixed' ? row.id.split('.')[0] : row.id}`,
          siblings: row.keys.filter((x) => x !== k),
          color: COLORS[out.length % COLORS.length],
        });
      });
    }
  }
  return out;
}

function usePhone() {
  const get = () => typeof window !== 'undefined' && (window.innerWidth < 768 || (window.innerHeight < 500 && matchMedia('(pointer: coarse)').matches));
  const [phone, setPhone] = useState(get);
  useEffect(() => {
    const on = () => setPhone(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return phone;
}

const NO_PATH = [];

function CurveWindow({ req }) {
  const t = useT();
  const { clip, media } = useCurveClip(req);
  const path = req.path || NO_PATH;
  const fps = useStudio((s) => s.doc?.settings.fps || 30);
  const box = useStudio((s) => s.prefs.curveBox);
  const phone = usePhone();
  const coarse = typeof window !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const items = useMemo(() => itemsFor(clip, media), [clip, media]);
  const mode = box?.mode === 'speed' ? 'speed' : 'value';
  const root = useRef(null);
  useBack(true, () => useStudio.getState().closeCurves());

  // which properties show: the requested row's, else the first animated row's
  const [shown, setShown] = useState(() => new Set());
  const [sel, setSel] = useState([]);
  const [view, setView] = useState(() => [0, Math.max(1e-3, clip?.duration || 1)]);
  const [kv, setKv] = useState(null);
  useEffect(() => {
    if (!clip) return;
    const row = (req.row && items.find((it) => it.row.id === req.row)?.row) || items[0]?.row;
    const keys = items.filter((it) => it.row === row).map((it) => it.k);
    setShown(new Set(keys));
    setSel(req.t != null ? keys.filter((k) => clip.keyframes[k]?.some((f) => sameT(f.t, req.t))).map((k) => ({ k, t: req.t })) : []);
    S().setKfPick(null);
    root.current?.focus({ preventScroll: true });
  }, [req.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // the clip went away (deleted, undone, another project): close
  useEffect(() => {
    if (!clip) S().closeCurves();
  }, [clip]);
  // keyframes that are gone leave the selection; the view stays inside the clip
  useEffect(() => {
    if (!clip) return;
    if (sel.some((s) => !clip.keyframes?.[s.k]?.some((f) => sameT(f.t, s.t)))) setSel((ss) => ss.filter((s) => clip.keyframes?.[s.k]?.some((f) => sameT(f.t, s.t))));
    const [a, b] = view;
    if (b > clip.duration + 1e-6 || a < 0) setView(clampView(a, b, clip.duration, fps));
  }, [clip, sel, view, fps]);

  const visible = items.filter((it) => shown.has(it.k));
  const local = useLocal(clip || { duration: 0, start: 0 });

  // ---- actions on the selected keyframes ---------------------------------------------------
  const editClip = useCallback((fn, coalesce) => clip && commitComp(path, (cd) => {
    const c = cd.clips.find((x) => x.id === clip.id);
    if (c) fn(c);
  }, coalesce), [clip, path]);
  const withSel = (fn, coalesce) => editClip((c) => {
    for (const s of sel) {
      const fr = c.keyframes?.[s.k];
      const i = fr ? fr.findIndex((f) => sameT(f.t, s.t)) : -1;
      if (i >= 0) fn(fr, i, s.k, c);
    }
  }, coalesce);
  const assist = (m) => sel.length && !clip.locked && withSel((fr, i) => applyAssist(fr, i, m));
  const onFirst = () => {
    const s = sel[0];
    const fr = s && clip?.keyframes?.[s.k];
    const i = fr ? fr.findIndex((f) => sameT(f.t, s.t)) : -1;
    return i >= 0 ? { fr, i, s } : null;
  };
  const first = onFirst();
  const current = first ? assistOf(first.fr, first.i) : null;
  const allSame = first && sel.every((s) => {
    const fr = clip.keyframes?.[s.k];
    const i = fr ? fr.findIndex((f) => sameT(f.t, s.t)) : -1;
    return i >= 0 && assistOf(fr, i) === current;
  });
  const del = () => {
    if (!sel.length || clip.locked) return;
    editClip((c) => {
      for (const s of sel) {
        const fr = c.keyframes?.[s.k];
        if (!fr) continue;
        c.keyframes[s.k] = fr.filter((f) => !sameT(f.t, s.t));
        if (!c.keyframes[s.k].length) delete c.keyframes[s.k];
      }
    });
    setSel([]);
  };
  const fit = () => {
    const ts = visible.flatMap((it) => (clip.keyframes[it.k] || []).map((f) => f.t));
    if (ts.length < 2) return setView([0, clip.duration]);
    const a = Math.min(...ts), b = Math.max(...ts);
    const pad = Math.max((b - a) * 0.08, 2 / fps);
    setView(clampView(a - pad, b + pad, clip.duration, fps));
  };
  const openValues = () => {
    if (!first || first.fr[first.i] == null) return;
    const it = items.find((x) => x.k === first.s.k);
    if (!it) return;
    setKv({ prop: { id: it.row.id, label: it.label, keys: [it.k] }, t: first.s.t, scale: it.unit.scale, suffix: it.unit.suffix });
  };
  const presets = (e) => {
    const value = first?.fr[first.i]?.ease;
    openMenu(e, [{
      render: (close) => (
        <div className="cw-presets" onPointerDown={(ev) => ev.stopPropagation()}>
          <EasePresets value={value}
            onTune={(ease) => withSel((fr, i) => { if (i < fr.length - 1) fr[i].ease = ease; }, `${clip.id}:spring`)}
            onFit={(rest) => withSel((fr, i, k, c) => {
              // the next keyframe moves; the one after it stays where it is
              const n = fr[i + 1];
              if (n) n.t = Math.min(fr[i].t + rest, fr[i + 2] ? fr[i + 2].t - 1 / fps : c.duration);
            })}
            onPick={(ease) => {
            withSel((fr, i) => { if (i < fr.length - 1) fr[i].ease = Array.isArray(ease) ? [...ease] : ease; });
            close();
          }} />
        </div>
      ),
    }]);
  };
  const setMode = (m) => S().setPref('curveBox', { ...(S().prefs.curveBox || {}), mode: m });

  const onKeyDown = (e) => {
    // typing in a field, or the Values dialog on top: theirs
    if (e.target.closest?.('input, textarea, select, .st-modal-bg')) return;
    const mod = e.ctrlKey || e.metaKey;
    let fn = null;
    if (e.key === 'F9') fn = () => assist(mod && e.shiftKey ? 'easeOut' : e.shiftKey ? 'easeIn' : 'easy');
    else if (mod && e.altKey && e.code === 'KeyH') fn = () => assist('hold');
    else if (mod && e.code === 'KeyZ') fn = e.shiftKey ? edit.redo : edit.undo;
    else if (mod && e.code === 'KeyY') fn = edit.redo;
    else if (mod && e.code === 'KeyA') fn = () => setSel(visible.flatMap((it) => (clip.keyframes[it.k] || []).map((f) => ({ k: it.k, t: f.t }))));
    else if (!mod && !e.altKey) {
      fn = {
        KeyS: () => assist('smooth'),
        KeyL: () => assist('linear'),
        KeyF: fit,
        KeyT: openValues,
        Delete: del,
        Backspace: del,
        Space: playback.toggle,
        Escape: () => (sel.length ? setSel([]) : S().closeCurves()),
      }[e.code] || null;
    }
    if (!fn) return;
    e.preventDefault();
    e.stopPropagation();
    fn();
  };

  // ---- the window frame ---------------------------------------------------------------------
  const [frame, setFrame] = useState(null);
  useLayoutEffect(() => {
    if (phone) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    const w = Math.min(Math.max(MIN_W, box?.w || 760), vw - 16);
    const h = Math.min(Math.max(MIN_H, box?.h || 340), vh - 16);
    const x = box?.x ?? Math.round((vw - w) / 2);
    const y = box?.y ?? Math.round(vh - h - 140);
    setFrame({ x: Math.max(8, Math.min(vw - w - 8, x)), y: Math.max(8, Math.min(vh - h - 8, y)), w, h });
  }, [phone]); // eslint-disable-line react-hooks/exhaustive-deps
  const gesture = (e, kind) => {
    if (e.button !== 0 || !frame || e.target.closest('button')) return;
    e.preventDefault();
    const x0 = e.clientX, y0 = e.clientY, f0 = frame;
    let last = f0;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      const vw = window.innerWidth, vh = window.innerHeight;
      last = kind === 'move'
        ? { ...f0, x: Math.max(8 - f0.w + 80, Math.min(vw - 80, f0.x + dx)), y: Math.max(0, Math.min(vh - 32, f0.y + dy)) }
        : { ...f0, w: Math.max(MIN_W, Math.min(vw - f0.x - 4, f0.w + dx)), h: Math.max(MIN_H, Math.min(vh - f0.y - 4, f0.h + dy)) };
      setFrame(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      S().setPref('curveBox', { ...(S().prefs.curveBox || {}), x: last.x, y: last.y, w: last.w, h: last.h });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  if (!clip) return null;
  const style = phone ? undefined : frame ? { left: frame.x, top: frame.y, width: frame.w, height: frame.h } : { visibility: 'hidden' };
  const toggleShown = (k) => setShown((s0) => {
    const s = new Set(s0);
    if (s.has(k)) s.delete(k);
    else s.add(k);
    return s;
  });
  const sections = [...new Set(items.map((it) => it.section))];
  const locked = !!clip.locked;

  return (
    <div ref={root} className="cw" data-phone={phone || undefined} style={style} role="dialog" aria-label={t('Curves')} tabIndex={-1}
      onKeyDown={onKeyDown} onPointerDown={() => root.current?.contains(document.activeElement) || root.current?.focus({ preventScroll: true })}>
      <header className="cw-head" onPointerDown={(e) => !phone && gesture(e, 'move')}>
        <span className="cw-title">{t('Curves')} · {clip.name || clip.text?.content?.split('\n')[0] || clip.kind}</span>
        <SegmentedControl size="sm" value={mode} onChange={setMode} ariaLabel={t('Graph')}
          options={[{ value: 'value', label: t('Value'), title: t('Value graph: the value over time') }, { value: 'speed', label: t('Speed'), title: t('Speed graph: how fast it changes') }]} />
        <button type="button" className="cw-icon" onClick={() => S().closeCurves()} aria-label={t('Close')} title={t('Close (Esc)')}><X className="w-4 h-4" /></button>
      </header>
      <div className="cw-tools" role="toolbar" aria-label={t('Keyframe interpolation')}>
        {ASSISTS.map(([id, name, key, [a, b]]) => (
          <button key={id} type="button" className="cw-tool" disabled={!sel.length || locked} aria-pressed={!!allSame && current === id}
            title={`${t(name)}${key ? ` (${key})` : id === 'smooth' ? ' (S)' : id === 'linear' ? ' (L)' : ''}`} onClick={() => assist(id)}>
            <KeyframeIcon size={13} inKind={a} outKind={b} /><span>{t(name)}</span>
          </button>
        ))}
        <span className="cw-sep" />
        <button type="button" className="cw-tool" disabled={!sel.length || locked} onClick={presets} title={t('Easing presets')}><span>{t('Presets')}</span></button>
        <button type="button" className="cw-tool" disabled={sel.length !== 1 || locked} onClick={openValues} title={t('Type the speed and influence (T)')}><SlidersHorizontal className="w-3.5 h-3.5" /><span>{t('Values')}</span></button>
        <span className="flex-1" />
        <button type="button" className="cw-tool" onClick={fit} title={t('Fit the keyframes (F)')}><Maximize2 className="w-3.5 h-3.5" /><span>{t('Fit')}</span></button>
        <button type="button" className="cw-tool danger" disabled={!sel.length || locked} onClick={del} title={t('Delete keyframes (Del)')}><Trash2 className="w-3.5 h-3.5" /></button>
      </div>
      <div className="cw-body">
        <ul className="cw-props" aria-label={t('Properties')}>
          {sections.map((title) => (
            <li key={title}>
              <span className="cw-sec">{t(title)}</span>
              <ul>
                {items.filter((it) => it.section === title).map((it) => (
                  <li key={it.k}>
                    <label className="cw-prop" style={{ '--c': it.color }}>
                      <input type="checkbox" checked={shown.has(it.k)} onChange={() => toggleShown(it.k)} />
                      <span className="cw-swatch" />
                      <span className="cw-name">{t(it.label)}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        {items.length === 0 ? (
          <p className="cw-note">{t('This clip has no keyframes yet. Set one with the ◆ next to a property in Effect Controls, then shape its motion here.')}</p>
        ) : visible.length === 0 ? (
          <p className="cw-note">{t('Tick a property on the left to see its curve.')}</p>
        ) : (
          <CurveGraph clip={clip} path={path} items={visible} mode={mode} view={view} setView={setView} sel={sel} setSel={setSel} fps={fps} local={local} coarse={coarse} />
        )}
      </div>
      {!phone && <div className="cw-grip" onPointerDown={(e) => gesture(e, 'size')} aria-hidden="true" />}
      {kv && (
        <KeyVelocityDialog clip={clip} prop={kv.prop} t={kv.t} path={path}
          unitsOf={() => ({ to: (v) => v * kv.scale, from: (v) => v / kv.scale, suffix: kv.suffix })} onClose={() => { setKv(null); root.current?.focus(); }} />
      )}
    </div>
  );
}
