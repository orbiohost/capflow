'use client';

/*
 * Advanced mode on phones ("Motion"): not the After Effects table, which can't work at 390px.
 *   MotionLayers   the open composition's layers as a vertical list: eye, kind, name, parent, lock.
 *                  Tap a layer to select it, tap it again for its properties (inspector sheet);
 *                  ••• for order, parent, duplicate, delete. "+ Layer" adds text, solids, shapes…
 *   KeyframeStrip  under the preview: one row per animated property of the selected layer. Drag a
 *                  diamond to retime it; tap one for its easing (linear, easy ease, hold…).
 */
import { setSwitch, soloTest, switchOn } from '../engine/visibility';
import { shownName } from '../spelling';
import { useMemo, useRef } from 'react';
import { ChevronLeft, Eye, EyeOff, Layers, Link2, Lock, MoreHorizontal, Plus, Unlock } from 'lucide-react';
import { useShownTime, useStudio } from '../store';
import { ANIMATABLE, formatTime } from '../model';
import * as ops from '../ops';
import { commitComp, compAt, compSize, duplicateLayers, layersOf, mutateComp, newLayer, MESHES, NEW_LAYERS, stepInOrder, setParent, toCompTime, toProjectTime } from '../advanced/comp';
import { GFX_BY_TYPE } from '../engine/gfx/effects';
import { applyAssist, assistOf } from '../components/inspector/keyframes/ease';
import { KeyframeIcon } from '../components/inspector/keyframes/KeyframeIcon';
import { sideKind } from '../components/inspector/keyframes/ease';
import { openMenu } from '../components/ui';
import { rowOfKey } from '../components/inspector/EffectControls/sections';
import { KIND_ICONS } from './kindIcons';
import { haptic } from './back';

const S = () => useStudio.getState();

function useComp() {
  const doc = useStudio((s) => s.doc);
  const path = useStudio((s) => s.compPath);
  return useMemo(() => compAt(doc, path), [doc, path]);
}

export function MotionLayers({ openInspector }) {
  const comp = useComp();
  const doc = useStudio((s) => s.doc);
  const selection = useStudio((s) => s.selection);
  const path = comp.path;
  const layers = layersOf(comp);
  const { W, H } = compSize(doc);
  const ct = () => toCompTime(comp, S().time);

  const tap = (clip) => {
    if (selection.includes(clip.id)) openInspector();
    else S().select([clip.id]);
  };
  const trackOf = (clip) => comp.tracks.find((t) => t.id === clip.trackId);
  const toggle = (clip, field) => {
    const value = !switchOn(clip, trackOf(clip), field);
    commitComp(path, (cd) => setSwitch(cd, [clip.id], field, value));
  };
  const soloed = soloTest(comp.tracks, comp.clips);
  const move = (clip, dir) => {
    if (commitComp(path, (cd) => stepInOrder(cd, [clip.id], dir))) S().notify('Magnetic main track is off now, so footage can be stacked freely. Undo brings it back.');
  };
  const parentMenu = (e, clip) => openMenu(e, [
    { label: `${!clip.parentId ? '✓  ' : '    '}No parent`, onClick: () => commitComp(path, (cd) => setParent(cd, clip.id, null, ct(), W, H)) },
    '-',
    ...layers.filter((l) => l.clip.id !== clip.id && l.clip.kind !== 'audio').map((l) => ({
      label: `${clip.parentId === l.clip.id ? '✓  ' : '    '}${l.index}. ${l.clip.name || l.clip.kind}`,
      onClick: () => commitComp(path, (cd) => {
        if (setParent(cd, clip.id, l.clip.id, ct(), W, H) === false) S().notify('That would make a loop: a layer can’t follow its own child', 'error');
      }),
    })),
  ]);
  const layerMenu = (e, clip) => openMenu(e, [
    { label: 'Properties', onClick: () => (S().select([clip.id]), openInspector()) },
    '-',
    { label: 'Bring to front', onClick: () => move(clip, 'top') },
    { label: 'Bring forward', onClick: () => move(clip, 'up') },
    { label: 'Send backward', onClick: () => move(clip, 'down') },
    { label: 'Send to back', onClick: () => move(clip, 'bottom') },
    '-',
    { label: 'Parent to…', onClick: (ev) => parentMenu(ev || e, clip) },
    ...(clip.kind === 'compound' ? [{ label: 'Open composition', onClick: () => S().setCompPath([...path, clip.id]) }] : []),
    { label: 'Duplicate', onClick: () => S().select(commitComp(path, (cd) => duplicateLayers(cd, [clip.id]))) },
    { label: 'Delete', danger: true, onClick: () => (commitComp(path, (cd) => ops.deleteClips(cd, [clip.id])), S().select([])) },
  ]);
  const add = (kind, mesh) => {
    const id = commitComp(path, (cd, c) => newLayer(cd, c, kind, S().doc.workArea, { W, H, mesh }));
    if (id) S().select([id]);
  };
  const addMenu = (e) => openMenu(e, NEW_LAYERS.map(([kind, label]) => (kind === 'model'
    ? { label, items: MESHES.map(([m, l]) => ({ label: l, onClick: () => add(kind, m) })) }
    : { label, onClick: () => add(kind) })));

  return (
    <div className="m-layers">
      <div className="m-layers-head">
        {path.length > 0 ? (
          <button type="button" className="m-chip" onClick={() => S().setCompPath(path.slice(0, -1))} aria-label="Back to the composition that holds this one">
            <ChevronLeft className="w-4 h-4" />{comp.chain[comp.chain.length - 2]?.name || 'Project'}
          </button>
        ) : null}
        <span className="m-layers-title">{comp.chain[comp.chain.length - 1]?.name || 'Composition'} · {layers.length} layer{layers.length === 1 ? '' : 's'}</span>
        <button type="button" className="m-chip accent" onClick={addMenu}><Plus className="w-4 h-4" />Layer</button>
      </div>
      <ul className="m-layer-list" role="listbox" aria-label="Layers">
        {layers.map(({ clip, track, index }) => {
          const hidden = switchOn(clip, track, 'hidden');
          const Icon = KIND_ICONS[clip.kind] || Layers;
          const parent = clip.parentId && layers.find((l) => l.clip.id === clip.parentId);
          const sel = selection.includes(clip.id);
          const animated = Object.values(clip.keyframes || {}).some((f) => f?.length);
          return (
            <li key={clip.id} role="option" aria-selected={sel} className="m-layer" data-hidden={hidden || (soloed && clip.kind !== 'audio' && !soloed(clip)) || undefined}
              onClick={() => tap(clip)} onContextMenu={(e) => (e.preventDefault(), layerMenu(e, clip))}>
              <button type="button" className="m-icon-btn" aria-label={hidden ? 'Show layer' : 'Hide layer'} title={hidden ? 'Show layer' : 'Hide layer'} onClick={(e) => (e.stopPropagation(), toggle(clip, 'hidden'))}>
                {hidden ? <EyeOff className="w-[18px] h-[18px]" /> : <Eye className="w-[18px] h-[18px]" />}
              </button>
              <span className="m-layer-num">{index}</span>
              <span className="m-layer-kind"><Icon className="w-4 h-4" /></span>
              <span className="m-layer-main">
                <span className="m-layer-name">{clip.name || clip.kind}{animated && <span className="m-layer-kf" aria-label="animated">◆</span>}</span>
                <span className="m-layer-sub">
                  {formatTime(clip.start, doc.settings.fps)} – {formatTime(clip.start + clip.duration, doc.settings.fps)}
                  {parent && <> · <Link2 className="w-3 h-3 inline" /> {parent.clip.name || parent.clip.kind}</>}
                </span>
              </span>
              <button type="button" className="m-icon-btn" aria-label={clip.locked ? 'Unlock layer' : 'Lock layer'} title={clip.locked ? 'Unlock layer' : 'Lock layer'} onClick={(e) => (e.stopPropagation(), toggle(clip, 'locked'))}>
                {clip.locked ? <Lock className="w-[18px] h-[18px]" /> : <Unlock className="w-[18px] h-[18px] opacity-40" />}
              </button>
              <button type="button" className="m-icon-btn" aria-label="Layer options" title="Layer options" onClick={(e) => (e.stopPropagation(), layerMenu(e, clip))}>
                <MoreHorizontal className="w-[18px] h-[18px]" />
              </button>
            </li>
          );
        })}
        {!layers.length && <li className="m-empty">No layers yet. Tap “+ Layer”, or add media from the bar below.</li>}
      </ul>
    </div>
  );
}

/** A short name for a keyframed property. */
function labelOf(clip, key) {
  const a = ANIMATABLE.find((x) => x.key === key);
  if (a) return a.label;
  if (key.startsWith('gfx.')) {
    const [, id, param] = key.split('.');
    const e = clip.gfx?.find((x) => x.id === id);
    const def = e && GFX_BY_TYPE[e.type];
    const p = def?.params.find((x) => param === x.key || param === `${x.key}X` || param === `${x.key}Y`);
    return `${shownName(def?.name) || 'Effect'} · ${shownName(p?.label) || param}${param.endsWith('X') && p?.type === 'point' ? ' X' : param.endsWith('Y') && p?.type === 'point' ? ' Y' : ''}`;
  }
  const names = { 'shape.fill': 'Fill', 'shape.stroke': 'Stroke', 'text.color': 'Text colour', 'text.strokeColor': 'Stroke colour', 'text.bgColor': 'Background', fill: 'Colour', 'shape.w': 'Width', 'shape.h': 'Height' };
  return names[key] || key.split('.').pop();
}

const EASES = [['linear', 'Linear'], ['easy', 'Easy ease'], ['easeIn', 'Ease in'], ['easeOut', 'Ease out'], ['smooth', 'Smooth'], ['hold', 'Hold']];

export function KeyframeStrip({ clip, openKeyframes }) {
  const comp = useComp();
  const path = comp.path;
  const ct = useShownTime((v) => toCompTime(comp, v));
  const lt = Math.max(0, Math.min(clip.duration, ct - clip.start));
  const keys = Object.keys(clip.keyframes || {}).filter((k) => clip.keyframes[k]?.length && !k.endsWith('.path'));
  const track = useRef(null);
  if (!keys.length) return null;
  const x = (t) => `${(t / Math.max(1e-6, clip.duration)) * 100}%`;
  const seek = (t) => S().scrubTo(toProjectTime(comp, clip.start + t));
  const timeAt = (clientX) => {
    const r = track.current.getBoundingClientRect();
    return Math.max(0, Math.min(clip.duration, ((clientX - r.left) / r.width) * clip.duration));
  };

  const keyDown = (e, key, i) => {
    e.stopPropagation();
    const frames = clip.keyframes[key];
    const t0 = frames[i].t;
    const x0 = e.clientX;
    let moved = false;
    const move = (ev) => {
      if (!moved && Math.abs(ev.clientX - x0) < 8) return;
      if (!moved) S().checkpoint();
      moved = true;
      const fps = S().doc.settings.fps || 30;
      const t = Math.round(timeAt(ev.clientX) * fps) / fps;
      mutateComp(path, (cd) => {
        const c = cd.clips.find((y) => y.id === clip.id);
        const fs = c?.keyframes?.[key];
        const f = fs?.find((y) => Math.abs(y.t - t0) < 1e-6) || fs?.find((y) => y.__drag);
        if (!f) return;
        f.__drag = true;
        f.t = t;
        fs.sort((a, b) => a.t - b.t);
      });
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (moved) {
        mutateComp(path, (cd) => {
          const fs = cd.clips.find((y) => y.id === clip.id)?.keyframes?.[key];
          fs?.forEach((f) => delete f.__drag);
        });
        haptic();
        return;
      }
      // a tap: its easing, and the rest
      const cur = assistOf(frames, i);
      openMenu(ev, [
        { label: `${labelOf(clip, key)} at ${t0.toFixed(2)}s`, disabled: true },
        '-',
        ...EASES.map(([mode, label]) => ({
          label: `${cur === mode ? '✓  ' : '    '}${label}`,
          disabled: mode === 'hold' && i === frames.length - 1,
          onClick: () => commitComp(path, (cd) => {
            const fs = cd.clips.find((y) => y.id === clip.id)?.keyframes?.[key];
            if (fs) applyAssist(fs, i, mode);
          }),
        })),
        { label: 'Edit curves…', onClick: () => {
          seek(t0);
          const media = S().doc.media.find((m) => m.id === clip.mediaId);
          S().openCurves(clip.id, rowOfKey(clip, media, key)?.row || null, t0, path);
        } },
        '-',
        { label: 'Go to keyframe', onClick: () => seek(t0) },
        { label: 'Delete keyframe', danger: true, onClick: () => commitComp(path, (cd) => {
          const c = cd.clips.find((y) => y.id === clip.id);
          const fs = c?.keyframes?.[key];
          if (!fs) return;
          fs.splice(i, 1);
          if (!fs.length) delete c.keyframes[key];
        }) },
      ]);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  return (
    <div className="m-kfstrip" aria-label="Keyframes of the selected layer">
      <div className="m-kf-labels">
        {keys.map((k) => <span key={k} className="m-kf-label" title={labelOf(clip, k)}>{labelOf(clip, k)}</span>)}
      </div>
      <div ref={track} className="m-kf-track" onPointerDown={(e) => seek(timeAt(e.clientX))}>
        {keys.map((k) => (
          <div key={k} className="m-kf-row">
            {clip.keyframes[k].map((f, i) => (
              <button key={i} type="button" className="m-kf-key" style={{ left: x(f.t) }} aria-label={`${labelOf(clip, k)} keyframe at ${f.t.toFixed(2)} seconds`}
                onPointerDown={(e) => keyDown(e, k, i)}>
                <KeyframeIcon inKind={sideKind(clip.keyframes[k], i, 'in')} outKind={sideKind(clip.keyframes[k], i, 'out')} size={13} />
              </button>
            ))}
          </div>
        ))}
        <span className="m-kf-playhead" style={{ left: x(lt) }} />
      </div>
    </div>
  );
}
