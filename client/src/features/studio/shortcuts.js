import { useEffect } from 'react';
import { cycleKeyframeView, edit, importFiles, playback } from './actions';
import { pickFiles } from './components/ui';
import { MEDIA_ACCEPT } from './formats';
import { useOpenStudio as useStudio } from './store';
import { syncCurrent } from './sync';
import { renderTimeline } from './engine/renderTimeline';
import { getPlayer } from './engine/player';
import { pickPencil } from './drawing';
import { toggleAnchorTool } from './advanced/AnchorAligner';
import { pickPen, pickSelect, pickShape, pickViewTool, togglePenTarget } from './shell/aeTools';

/** Shown in the shortcuts screen; keep in sync with the handler below. */
export const SHORTCUTS = [
  ['Playback', [
    ['Space', 'Play / pause'],
    ['J / K / L', 'Back 2 s / pause / play (L again: +2 s)'],
    ['← / →', 'Previous / next frame'],
    ['Shift + ← / →', 'Back / forward 1 s'],
    ['↑ / ↓', 'Previous / next edit point'],
    ['Home / End', 'Start / end'],
    ['\\', 'Toggle loop'],
    ['Enter', 'Render from the playhead and play; again to stop'],
    ['F', 'Fullscreen preview'],
  ]],
  ['Editing', [
    ['S  or  Ctrl + B', 'Split at playhead'],
    ['Delete / Backspace', 'Delete selection'],
    ['Shift + Delete', 'Ripple delete'],
    ['Ctrl + C / X / V', 'Copy / cut / paste'],
    ['Ctrl + D', 'Duplicate'],
    ['Ctrl + A', 'Select all'],
    ['Ctrl + I', 'Import media'],
    ['Ctrl + J', 'Ask the Assistant'],
    ['Ctrl + G / Ctrl + Shift + G', 'Group / ungroup'],
    ['Alt + ← / →', 'Nudge selection by a frame'],
    ['M', 'Add marker'],
    ['I / O', 'Mark In / Out point at the playhead (Basic mode)'],
    ['Shift + I / O', 'Go to the In / Out point'],
    ['Alt + I / O / X', 'Clear In / Out / both'],
    ['; / \'', 'Lift / extract In → Out (extract closes the gap)'],
    ['Ctrl+S', 'Save & sync to your account (opens on your other devices)'],
    ['Ctrl+Shift+S', 'Save project to device (.framity file)'],
    ['T', 'Apply the default transition (selected clips, or the edge nearest the playhead)'],
    ['Ctrl + Z', 'Undo'],
    ['Ctrl + Y / Ctrl + Shift + Z', 'Redo'],
    ['Esc', 'Clear selection'],
  ]],
  ['Timeline', [
    ['+ / -', 'Zoom in / out'],
    ['Shift + Z', 'Fit timeline to window'],
    ['N', 'Toggle snapping'],
    ['Alt + C', 'Compact / normal track height'],
    ['Alt + Shift + C', 'Collapse / expand all tracks'],
    ['R', 'Toggle ripple editing'],
  ]],
  ['Advanced mode (layer timeline)', [
    ['P / S / R / T / A', 'Show Position / Scale / Rotation / Opacity / Anchor Point (Shift: add)'],
    ['U / UU', 'Show only animated properties / every modified property'],
    ['E / M / F / L', 'Show effects / mask paths / mask feather / audio levels'],
    ['J / K', 'Previous / next keyframe or layer edge'],
    ['Shift + click a layer', 'Select every layer from the last one clicked to this one'],
    ['Ctrl + click a layer', 'Add / remove one layer (Ctrl + Shift: add a whole range)'],
    ['Drag a layer name', 'Move the selected layers up / down in the stack'],
    ['B / N', 'Work area start / end at the playhead'],
    ['I / O', 'Go to the layer in / out point'],
    ['[ / ]', 'Move the layer so its in / out point is at the playhead'],
    ['Alt + [ / ]', 'Trim the in / out point to the playhead'],
    ['F9 / Shift+F9 / Ctrl+Shift+F9', 'Easy ease / ease in / ease out the selected keyframes'],
    ['Ctrl + Alt + A', 'Anchor Point aligner (snap the anchor to a corner, edge or centre)'],
    ['Ctrl + Shift + C', 'Precompose'],
    ['Esc / Alt + ↑', 'Leave the open composition (back to its parent)'],
    ['Ctrl + Shift + D', 'Split layer'],
    ['Ctrl + Alt + ↑ / ↓', 'Move the layers up / down one step (Shift: to the top / bottom). Ctrl + ] / [ does the same'],
    ['Ctrl + D', 'Duplicate the layers, each copy right above its original'],
    ['Ctrl + C / Ctrl + V', 'With keyframes selected: copy them, paste at the playhead (onto the selected layers)'],
  ]],
  ['Tools (Advanced)', [
    ['V', 'Selection tool'], ['H', 'Hand tool (drag to pan the viewer)'], ['Z', 'Zoom tool (click: in, Alt+click: out)'],
    ['C', 'Camera tools: Orbit → Track XY → Track Z (3D layers)'], ['Y', 'Anchor point tool'], ['Q', 'Shape tools: Rectangle → Ellipse → Triangle → Star'],
    ['G', 'Pen tool'], ['Alt + G', 'Pen: switch between drawing a shape and a mask'], ['Esc', 'Back to the Selection tool'],
  ]],
  ['Tools (Basic)', [
    ['V', 'Selection tool'], ['A', 'Track Select Forward (Shift: all tracks)'], ['B', 'Ripple Edit tool'], ['C', 'Razor tool (Shift: all tracks)'],
    ['Y', 'Slip tool'], ['H', 'Hand tool'], ['Z', 'Zoom tool (Alt: zoom out)'], ['Esc', 'Back to the Selection tool'], ['`', 'Maximize / restore the panel under the pointer'],
  ]],
  ['Help', [['?', 'Show this list']]],
];

export function useStudioShortcuts({ onFullscreen, onHelp, onFit }) {
  useEffect(() => {
    const onKeyDown = (e) => {
      const t = e.target;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return;
      const s = useStudio.getState();
      if (!s.doc) return;
      const mod = e.ctrlKey || e.metaKey;
      const fps = s.doc.settings.fps || 30;
      const basic = s.prefs.editorMode !== 'advanced';
      let action = null;
      if (mod && e.altKey && e.code === 'KeyA') action = toggleAnchorTool;
      // Alt+G: the pen draws a shape or a mask (Advanced mode)
      else if (e.altKey && !mod && !basic && e.code === 'KeyG') action = togglePenTarget;
      else if (mod) {
        action = {
          KeyZ: e.shiftKey ? edit.redo : edit.undo,
          KeyY: edit.redo,
          // Ctrl+Shift+C: pre-compose, as in Advanced mode (After Effects)
          KeyC: e.shiftKey ? (basic ? edit.precompose : null) : edit.copy,
          KeyX: edit.cut,
          KeyV: edit.paste,
          KeyD: edit.duplicate,
          KeyA: edit.selectAll,
          KeyB: edit.split,
          KeyJ: s.assistantOn ? () => s.showPanel('assistant') : null,
          KeyI: async () => importFiles(await pickFiles({ accept: MEDIA_ACCEPT })),
          KeyG: e.shiftKey ? edit.ungroup : edit.group,
          KeyS: e.shiftKey ? () => window.dispatchEvent(new Event('studio:save-project-file')) : () => syncCurrent(),
        }[e.code];
      } else if (e.altKey) {
        action = {
          ArrowLeft: () => edit.nudge(-1 / fps),
          ArrowRight: () => edit.nudge(1 / fps),
          ArrowUp: basic ? edit.closeCompound : null,
          KeyI: () => edit.clearInOut('in'),
          KeyO: () => edit.clearInOut('out'),
          KeyX: () => edit.clearInOut('both'),
          KeyK: basic ? cycleKeyframeView : null,
          KeyC: e.shiftKey
            ? () => {
                const fold = !s.doc.tracks.every((x) => x.collapsed);
                s.mutate((d) => d.tracks.forEach((x) => (x.collapsed = fold)));
              }
            : () => s.setPref('trackSize', s.prefs.trackSize === 'compact' ? 'normal' : 'compact'),
        }[e.code];
      } else {
        action = {
          Space: playback.toggle,
          // render from the playhead (not while a button has focus or a canvas tool such as the pen uses Enter)
          Enter: t.closest?.('button, a, [role="button"], [role="menuitem"]') || s.canvasTool ? null : () => renderTimeline(getPlayer()),
          NumpadEnter: t.closest?.('button, a, [role="button"], [role="menuitem"]') || s.canvasTool ? null : () => renderTimeline(getPlayer()),
          KeyJ: () => playback.shuttle(-1),
          KeyK: () => playback.shuttle(0),
          KeyL: () => playback.shuttle(1),
          ArrowLeft: () => (e.shiftKey ? playback.seekBy(-1) : playback.step(-1)),
          ArrowRight: () => (e.shiftKey ? playback.seekBy(1) : playback.step(1)),
          ArrowUp: playback.prevEdit,
          ArrowDown: playback.nextEdit,
          Home: playback.toStart,
          End: playback.toEnd,
          KeyS: edit.split,
          // In / Out points (Premiere): I / O mark, Shift+I / Shift+O go there, ; lift, ' extract
          KeyI: e.shiftKey ? () => s.doc.workArea && playback.seek(s.doc.workArea.start) : () => edit.markIn(),
          KeyO: e.shiftKey ? () => s.doc.workArea && playback.seek(s.doc.workArea.end) : () => edit.markOut(),
          Semicolon: edit.lift,
          Quote: edit.extract,
          Delete: () => edit.delete(e.shiftKey || s.prefs.ripple),
          Backspace: () => edit.delete(e.shiftKey || s.prefs.ripple),
          KeyM: () => edit.addMarker(),
          KeyT: edit.defaultTransition,
          Equal: () => s.setZoom(s.zoom * 1.25),
          NumpadAdd: () => s.setZoom(s.zoom * 1.25),
          Minus: () => s.setZoom(s.zoom / 1.25),
          NumpadSubtract: () => s.setZoom(s.zoom / 1.25),
          KeyZ: e.shiftKey ? onFit : basic ? () => s.setTlTool('zoom') : null,
          // Tools panel (Premiere letters; Advanced mode keeps these keys for After Effects)
          ...(basic && !e.shiftKey ? {
            KeyV: () => s.setTlTool('select'),
            KeyA: () => s.setTlTool('track'),
            KeyB: () => s.setTlTool('ripple'),
            KeyC: () => s.setTlTool('razor'),
            KeyY: () => s.setTlTool('slip'),
            KeyH: () => s.setTlTool('hand'),
          } : {}),
          ...(!basic && e.shiftKey ? { KeyG: pickPencil } : {}),
          // After Effects toolbar letters (Advanced mode; the layer timeline keeps P S R T A U E...)
          ...(!basic && !e.shiftKey ? {
            KeyV: pickSelect,
            KeyH: () => pickViewTool('hand'),
            KeyZ: () => pickViewTool('zoom'),
            KeyY: toggleAnchorTool,
            KeyG: pickPen,
            // Q: the shape tool, again for the next shape (Rectangle → Ellipse → Triangle → Star)
            KeyQ: () => {
              const order = ['rect', 'circle', 'triangle', 'star'];
              const cur = s.canvasTool?.type === 'shapeDraw' ? s.canvasTool.shape : null;
              pickShape(cur ? order[(order.indexOf(cur) + 1) % order.length] : 'rect');
            },
          } : {}),
          // maximize / restore the panel under the pointer (docking workspace)
          Backquote: () => window.dispatchEvent(new Event('studio:maximize-panel')),
          KeyN: () => s.setPref('snapping', !s.prefs.snapping),
          KeyR: () => s.setPref('ripple', !s.prefs.ripple),
          KeyF: onFullscreen,
          Backslash: () => s.setPref('loop', !s.prefs.loop),
          Escape: () => (s.viewTool || ['shapeDraw', 'pencil', 'rig'].includes(s.canvasTool?.type) ? pickSelect() : s.tlTool !== 'select' ? s.setTlTool('select') : basic && !s.selection.length && s.compPath.length ? edit.closeCompound() : s.select([])),
          Slash: e.shiftKey ? onHelp : null,
        }[e.code];
        if (e.key === '?') action = onHelp;
      }
      if (action) {
        e.preventDefault();
        action();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onFullscreen, onHelp, onFit]);
}
