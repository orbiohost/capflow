import { useEffect } from 'react';
import { queueItemFor, useRenderQueue } from './renderQueue';
import { clipEnd } from '../model';
import { commitComp, moveLayers, setWorkArea, splitLayers, trimLayer } from './comp';
import { toggleAnchorTool } from './AnchorAligner';
import { TRANSFORM, propsFor } from './layerProps';
import { S } from './compShared';

// UU (two U presses close together): modified properties instead of animated ones
let lastU = 0;

/** The Advanced timeline's After Effects keyboard shortcuts (Space, arrows, undo... stay with Basic mode's handler). */
export function useCompKeys({ comp, path, fps, layers, mediaOf, setGraph, setRqOpen, keySelRef, selLayers, selectedOrAll, compTime, seekComp, reveal, revealAnimated, revealModified, doPrecompose, deleteLayers, deleteKeys, assistKeys, copyKeys, canPasteKeys, pasteKeys, moveInStack, duplicate, newMask, ramPreview, toggleRemap, markLayers }) {
  useEffect(() => {
    const onKey = (e) => {
      const tg = e.target;
      if (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.tagName === 'SELECT' || tg.isContentEditable) return;
      const mod = e.ctrlKey || e.metaKey;
      const t = compTime();
      const ids = selLayers();
      let fn = null;
      // leave a nested composition: Alt+Up, or Esc with nothing selected
      if (!comp.root && ((e.altKey && !mod && e.code === 'ArrowUp') || (e.code === 'Escape' && !mod && !ids.length && !keySelRef.current.length))) fn = () => S().setCompPath(path.slice(0, -1));
      else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyC' && keySelRef.current.length) fn = () => copyKeys(keySelRef.current);
      else if (mod && !e.shiftKey && !e.altKey && e.code === 'KeyV' && canPasteKeys()) fn = pasteKeys;
      else if (mod && e.altKey && e.code === 'KeyA') fn = toggleAnchorTool;
      else if (mod && e.shiftKey && e.code === 'KeyC') fn = doPrecompose;
      else if (mod && e.shiftKey && e.code === 'KeyD') fn = () => ids.length && commitComp(path, (cd) => splitLayers(cd, t, ids));
      else if (mod && !e.shiftKey && e.code === 'KeyD') fn = () => duplicate(ids);
      else if (mod && !e.shiftKey && e.code === 'KeyA') fn = () => S().select(layers.filter((l) => !l.clip.locked).map((l) => l.clip.id));
      // After Effects: Ctrl+Alt+Up / Down moves the layers one step, with Shift all the way
      else if (mod && e.altKey && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) fn = () => moveInStack(e.code === 'ArrowUp' ? (e.shiftKey ? 'top' : 'up') : e.shiftKey ? 'bottom' : 'down');
      else if (mod && e.code === 'BracketRight') fn = () => moveInStack(e.shiftKey ? 'top' : 'up');
      else if (mod && e.code === 'BracketLeft') fn = () => moveInStack(e.shiftKey ? 'bottom' : 'down');
      else if (mod && e.shiftKey && e.code === 'KeyN') fn = () => {
        const c = comp.clips.find((x) => x.id === ids[0]);
        if (c && c.kind !== 'audio') newMask(c, 'rect');
      };
      else if (!mod && !e.altKey && e.code === 'KeyM' && ids.some((id) => comp.clips.find((c) => c.id === id)?.masks?.length)) fn = () => {
        // M: the mask paths of the selected layers (Shift+M: every mask property)
        for (const id of ids) {
          const c = comp.clips.find((x) => x.id === id);
          const props = (c?.masks || []).flatMap((m) => (e.shiftKey ? ['path', 'feather', 'opacity', 'expansion'] : ['path']).map((f) => `mask.${m.id}.${f}`));
          if (props.length) reveal([id], props, false);
        }
      };
      else if (!mod && !e.altKey && e.code === 'KeyF' && ids.some((id) => comp.clips.find((c) => c.id === id)?.masks?.length)) fn = () => {
        // F: mask feather
        for (const id of ids) {
          const c = comp.clips.find((x) => x.id === id);
          const props = (c?.masks || []).map((m) => `mask.${m.id}.feather`);
          if (props.length) reveal([id], props, e.shiftKey);
        }
      };
      else if (mod && e.altKey && e.code === 'KeyT') fn = () => {
        const c = comp.clips.find((x) => x.id === ids[0]);
        if (c && ['video', 'audio', 'gif', 'compound'].includes(c.kind)) toggleRemap(c);
      };
      else if (e.code === 'F3' && e.shiftKey) fn = () => setGraph((g) => !g);
      else if (e.code === 'Numpad0') fn = ramPreview;
      // numpad *: a marker on the selected layers, as in After Effects
      else if (!mod && e.code === 'NumpadMultiply' && ids.length) fn = () => markLayers(ids);
      else if (mod && !e.shiftKey && e.code === 'KeyM') fn = () => {
        // Ctrl+M: add this composition to the Render Queue
        useRenderQueue.getState().add(queueItemFor(S().doc, S().compPath));
        (S().dockActive ? S().showPanel('renderQueue') : setRqOpen(true));
      };
      else if (!mod && !e.altKey && e.code === 'KeyC' && comp.clips.some((c) => c.threeD || ['camera', 'light', 'model'].includes(c.kind))) fn = () => {
        // C: cycle the camera tools, as in After Effects
        const order = ['orbit', 'track', 'dolly'];
        const cur = S().canvasTool?.type === 'camera3d' ? order.indexOf(S().canvasTool.mode) : -1;
        S().setCanvasTool({ type: 'camera3d', mode: order[(cur + 1) % order.length] });
      };
      else if (e.code === 'F9') fn = () => assistKeys(keySelRef.current, e.shiftKey && mod ? 'easeOut' : e.shiftKey ? 'easeIn' : 'easy');
      else if (mod || e.altKey) {
        if (e.altKey && !mod && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
          // Alt+[ / Alt+]: trim the in / out point to the playhead
          const edge = e.code === 'BracketLeft' ? 'start' : 'end';
          fn = () => ids.length && commitComp(path, (cd, c) => ids.forEach((id) => trimLayer(cd, c, id, edge, t)));
        }
      } else {
        const prop = TRANSFORM.find((p) => p.short === e.code);
        if (prop) fn = () => reveal(selectedOrAll(), prop.id === 'rotation' ? ['rotation', 'rx', 'ry'] : [prop.id], e.shiftKey);
        else if (e.code === 'KeyU') {
          const double = Date.now() - lastU < 450;
          lastU = double ? 0 : Date.now();
          fn = () => (double ? revealModified(selectedOrAll()) : revealAnimated(selectedOrAll()));
        } else if (e.code === 'KeyL') fn = () => {
          // L: audio levels of the layers that have sound
          for (const id of selectedOrAll()) {
            const c = comp.clips.find((x) => x.id === id);
            if (c && propsFor(c, mediaOf(c.mediaId)).some((p) => p.id === 'volume')) reveal([id], ['volume'], e.shiftKey);
          }
        };
        else if (e.code === 'KeyE') fn = () => {
          // E: the effects of the selected layers
          for (const id of selectedOrAll()) {
            const c = comp.clips.find((x) => x.id === id);
            const ids2 = c ? propsFor(c, mediaOf(c.mediaId)).filter((p) => p.group === 'Effects').map((p) => p.id) : [];
            if (ids2.length) reveal([id], ids2, e.shiftKey);
          }
        };
        else if (e.code === 'KeyB') fn = () => commitComp(path, (d) => setWorkArea(d, t, d.workArea?.end ?? comp.duration));
        else if (e.code === 'KeyN') fn = () => commitComp(path, (d) => setWorkArea(d, d.workArea?.start ?? 0, t));
        else if (e.code === 'KeyJ' || e.code === 'KeyK') fn = () => jumpKey(e.code === 'KeyK' ? 1 : -1);
        else if (e.code === 'KeyI' || e.code === 'KeyO') {
          fn = () => {
            const c = comp.clips.find((x) => x.id === ids[0]);
            if (c) seekComp(e.code === 'KeyI' ? c.start : clipEnd(c) - 1 / fps);
          };
        } else if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
          // [ / ]: move the layer so its in / out point sits at the playhead
          fn = () => ids.length && commitComp(path, (cd, c) => {
            // each layer's own in / out point goes to the playhead
            for (const id of ids) {
              const x = cd.clips.find((y) => y.id === id);
              if (!x.locked) moveLayers(cd, c, { [id]: x.start }, e.code === 'BracketLeft' ? t - x.start : t - clipEnd(x));
            }
          });
        } else if ((e.code === 'Delete' || e.code === 'Backspace') && (keySelRef.current.length || ids.length)) {
          fn = () => (keySelRef.current.length ? deleteKeys(keySelRef.current) : deleteLayers(ids));
        }
      }
      if (fn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        fn();
      }
    };
    window.addEventListener('keydown', onKey, true);
    // the Preview panel's RAM preview button
    window.addEventListener('studio:ram-preview', ramPreview);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('studio:ram-preview', ramPreview);
    };
  });

  /** J / K: previous / next keyframe or layer edge of the selected (or all) layers. */
  const jumpKey = (dir) => {
    const t = compTime();
    const pts = [];
    for (const id of selectedOrAll()) {
      const c = comp.clips.find((x) => x.id === id);
      if (!c) continue;
      pts.push(c.start, clipEnd(c));
      for (const frames of Object.values(c.keyframes || {})) for (const f of frames) pts.push(c.start + f.t);
    }
    const next = dir > 0 ? pts.filter((p) => p > t + 1e-4).sort((a, b) => a - b)[0] : pts.filter((p) => p < t - 1e-4).sort((a, b) => b - a)[0];
    if (next != null) seekComp(next);
  };
}
