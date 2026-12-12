import { useEffect } from 'react';
import { edit, playback } from './actions';
import { useStudio } from './store';
import { syncCurrent } from './sync';
import { renderTimeline } from './engine/autoCache';
import { getPlayer } from './engine/player';
import { toggleAnchorTool } from './advanced/AnchorAligner';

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
    ['Enter', 'Render the timeline (In → Out when set) and play it; again to stop'],
    ['F', 'Fullscreen preview'],
  ]],
  ['Editing', [
    ['S  or  Ctrl + B', 'Split at playhead'],
    ['Delete / Backspace', 'Delete selection'],
    ['Shift + Delete', 'Ripple delete'],
    ['Ctrl + C / X / V', 'Copy / cut / paste'],
    ['Ctrl + D', 'Duplicate'],
    ['Ctrl + A', 'Select all'],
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
    ['U', 'Show only animated properties'],
    ['J / K', 'Previous / next keyframe or layer edge'],
    ['B / N', 'Work area start / end at the playhead'],
    ['I / O', 'Go to the layer in / out point'],
    ['[ / ]', 'Move the layer so its in / out point is at the playhead'],
    ['Alt + [ / ]', 'Trim the in / out point to the playhead'],
    ['F9 / Shift+F9 / Ctrl+Shift+F9', 'Easy ease / ease in / ease out the selected keyframes'],
    ['Ctrl + Alt + A', 'Anchor Point aligner (snap the anchor to a corner, edge or centre)'],
    ['Ctrl + Shift + C', 'Precompose'],
    ['Esc / Alt + ↑', 'Leave the open composition (back to its parent)'],
    ['Ctrl + Shift + D', 'Split layer'],
    ['Ctrl + ] / [', 'Bring forward / send backward (Shift: to front / back)'],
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
      let action = null;
      if (mod && e.altKey && e.code === 'KeyA') action = toggleAnchorTool;
      else if (mod) {
        action = {
          KeyZ: e.shiftKey ? edit.redo : edit.undo,
          KeyY: edit.redo,
          KeyC: edit.copy,
          KeyX: edit.cut,
          KeyV: edit.paste,
          KeyD: edit.duplicate,
          KeyA: edit.selectAll,
          KeyB: edit.split,
          KeyG: e.shiftKey ? edit.ungroup : edit.group,
          KeyS: e.shiftKey ? () => window.dispatchEvent(new Event('studio:save-project-file')) : () => syncCurrent(),
        }[e.code];
      } else if (e.altKey) {
        action = {
          ArrowLeft: () => edit.nudge(-1 / fps),
          ArrowRight: () => edit.nudge(1 / fps),
          KeyI: () => edit.clearInOut('in'),
          KeyO: () => edit.clearInOut('out'),
          KeyX: () => edit.clearInOut('both'),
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
          // Premiere: Render In to Out (not while a button has focus or a canvas tool such as the pen uses Enter)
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
          KeyZ: e.shiftKey ? onFit : null,
          KeyN: () => s.setPref('snapping', !s.prefs.snapping),
          KeyR: () => s.setPref('ripple', !s.prefs.ripple),
          KeyF: onFullscreen,
          Backslash: () => s.setPref('loop', !s.prefs.loop),
          Escape: () => s.select([]),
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
