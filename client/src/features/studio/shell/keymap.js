/*
 * Custom keyboard shortcuts. The editor's own handler (shortcuts.js) keeps the default keys; this
 * layer sits in front of it (capture phase) and only acts once the user has changed something:
 *   - a command bound to a new key runs on that key (and the event goes no further)
 *   - a command moved off its default key leaves that key silent (unless another command now has it)
 * Bindings live in prefs.shortcuts: { commandId: 'Ctrl+Shift+K' | '' (no key) }.
 */
import { useEffect } from 'react';
import { useStudio } from '../store';
import { cycleKeyframeView, edit, playback } from '../actions';
import { renderTimeline } from '../engine/renderTimeline';
import { getPlayer } from '../engine/player';
import { syncCurrent } from '../sync';

const S = useStudio.getState;
const panel = (id) => () => S().showPanel?.(id);
const send = (name) => () => window.dispatchEvent(new Event(name));

/** [id, label, group, default keys, run, only] — `only`: 'basic' | 'advanced' when it applies to one mode. */
export const COMMANDS = [
  ['playPause', 'Play / pause', 'Playback', ['Space'], () => playback.toggle()],
  ['shuttleBack', 'Shuttle back (J)', 'Playback', ['J'], () => playback.shuttle(-1), 'basic'],
  ['shuttleStop', 'Shuttle stop (K)', 'Playback', ['K'], () => playback.shuttle(0), 'basic'],
  ['shuttleFwd', 'Shuttle forward (L)', 'Playback', ['L'], () => playback.shuttle(1), 'basic'],
  ['prevFrame', 'Previous frame', 'Playback', ['Left'], () => playback.step(-1)],
  ['nextFrame', 'Next frame', 'Playback', ['Right'], () => playback.step(1)],
  ['back1', 'Back 1 second', 'Playback', ['Shift+Left'], () => playback.seekBy(-1)],
  ['fwd1', 'Forward 1 second', 'Playback', ['Shift+Right'], () => playback.seekBy(1)],
  ['prevEdit', 'Previous edit point', 'Playback', ['Up'], () => playback.prevEdit()],
  ['nextEdit', 'Next edit point', 'Playback', ['Down'], () => playback.nextEdit()],
  ['toStart', 'Go to start', 'Playback', ['Home'], () => playback.toStart()],
  ['toEnd', 'Go to end', 'Playback', ['End'], () => playback.toEnd()],
  ['loop', 'Loop playback', 'Playback', ['\\'], () => S().setPref('loop', !S().prefs.loop)],
  ['render', 'Render from playhead', 'Playback', ['Enter'], () => renderTimeline(getPlayer())],
  ['fullscreen', 'Fullscreen preview', 'Playback', ['F'], send('studio:fullscreen')],

  ['split', 'Split at playhead', 'Editing', ['S', 'Ctrl+B'], () => edit.split(), 'basic'],
  ['delete', 'Delete', 'Editing', ['Delete', 'Backspace'], () => edit.delete(S().prefs.ripple)],
  ['rippleDelete', 'Ripple delete', 'Editing', ['Shift+Delete'], () => edit.delete(true)],
  ['copy', 'Copy', 'Editing', ['Ctrl+C'], () => edit.copy()],
  ['cut', 'Cut', 'Editing', ['Ctrl+X'], () => edit.cut()],
  ['paste', 'Paste', 'Editing', ['Ctrl+V'], () => edit.paste()],
  ['duplicate', 'Duplicate', 'Editing', ['Ctrl+D'], () => edit.duplicate()],
  ['selectAll', 'Select all', 'Editing', ['Ctrl+A'], () => edit.selectAll()],
  ['undo', 'Undo', 'Editing', ['Ctrl+Z'], () => edit.undo()],
  ['redo', 'Redo', 'Editing', ['Ctrl+Y', 'Ctrl+Shift+Z'], () => edit.redo()],
  ['marker', 'Add marker', 'Editing', ['M'], () => edit.addMarker(), 'basic'],
  ['markIn', 'Mark In', 'Editing', ['I'], () => edit.markIn(), 'basic'],
  ['markOut', 'Mark Out', 'Editing', ['O'], () => edit.markOut(), 'basic'],
  ['lift', 'Lift In → Out', 'Editing', [';'], () => edit.lift()],
  ['extract', 'Extract In → Out', 'Editing', ["'"], () => edit.extract()],
  ['transition', 'Apply default transition', 'Editing', ['T'], () => edit.defaultTransition(), 'basic'],
  ['group', 'Group', 'Editing', ['Ctrl+G'], () => edit.group()],
  ['ungroup', 'Ungroup', 'Editing', ['Ctrl+Shift+G'], () => edit.ungroup()],
  ['nudgeL', 'Nudge left a frame', 'Editing', ['Alt+Left'], () => edit.nudge(-1 / (S().doc.settings.fps || 30))],
  ['nudgeR', 'Nudge right a frame', 'Editing', ['Alt+Right'], () => edit.nudge(1 / (S().doc.settings.fps || 30))],
  ['save', 'Save & sync', 'Editing', ['Ctrl+S'], () => syncCurrent()],
  ['saveFile', 'Save project to device', 'Editing', ['Ctrl+Shift+S'], send('studio:save-project-file')],

  ['zoomIn', 'Zoom in', 'Timeline', ['='], () => S().setZoom(S().zoom * 1.25)],
  ['zoomOut', 'Zoom out', 'Timeline', ['-'], () => S().setZoom(S().zoom / 1.25)],
  ['fit', 'Fit timeline to window', 'Timeline', ['Shift+Z'], send('studio:fit-timeline')],
  ['snapping', 'Snapping on / off', 'Timeline', ['N'], () => S().setPref('snapping', !S().prefs.snapping), 'basic'],
  ['rippleMode', 'Ripple editing on / off', 'Timeline', ['R'], () => S().setPref('ripple', !S().prefs.ripple), 'basic'],
  ['kfShow', 'Keyframes: off / selected clip / all clips', 'Timeline', ['Alt+K'], () => cycleKeyframeView(), 'basic'],

  ['toolSelect', 'Selection tool', 'Tools', ['V'], () => S().setTlTool('select'), 'basic'],
  ['toolTrack', 'Track Select Forward tool', 'Tools', ['A'], () => S().setTlTool('track'), 'basic'],
  ['toolRipple', 'Ripple Edit tool', 'Tools', ['B'], () => S().setTlTool('ripple'), 'basic'],
  ['toolRazor', 'Razor tool', 'Tools', ['C'], () => S().setTlTool('razor'), 'basic'],
  ['toolSlip', 'Slip tool', 'Tools', ['Y'], () => S().setTlTool('slip'), 'basic'],
  ['toolHand', 'Hand tool', 'Tools', ['H'], () => S().setTlTool('hand'), 'basic'],
  ['toolZoom', 'Zoom tool', 'Tools', ['Z'], () => S().setTlTool('zoom'), 'basic'],

  // no default keys: assign your own
  ['pAssistant', 'Show the Assistant', 'Panels', ['Ctrl+J'], panel('assistant')],
  ['pColor', 'Show colour settings (Properties)', 'Panels', [], panel('color')],
  ['pScopes', 'Show Scopes', 'Panels', [], panel('scopes')],
  ['pMixer', 'Show Audio Track Mixer', 'Panels', [], panel('mixer')],
  ['pSound', 'Show sound settings (Properties)', 'Panels', [], panel('essentialSound')],
  ['pHistory', 'Show History', 'Panels', [], panel('history')],
  ['pMarkers', 'Show Markers', 'Panels', [], panel('markers')],
  ['export', 'Export', 'Panels', [], send('studio:open-export')],
].map(([id, label, group, keys, run, only]) => ({ id, label, group, keys, run, only }));

const KEY_NAMES = {
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Escape: 'Esc', Backspace: 'Backspace', Delete: 'Delete', Tab: 'Tab',
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Slash: '/', Comma: ',', Period: '.',
  Minus: '-', Equal: '=', Backquote: '`', NumpadAdd: '=', NumpadSubtract: '-', Insert: 'Insert',
};

/** "Ctrl+Shift+K" for a key event (⌘ counts as Ctrl); null for a bare modifier. */
export function comboOf(e) {
  const c = e.code || '';
  let key = KEY_NAMES[c];
  if (!key) {
    if (/^Key[A-Z]$/.test(c)) key = c.slice(3);
    else if (/^Digit\d$/.test(c)) key = c.slice(5);
    else if (/^Numpad\d$/.test(c)) key = c.slice(6);
    else if (/^F\d{1,2}$/.test(c)) key = c;
    else return null;
  }
  return [(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+');
}

/** The keys a command answers to now. */
export const keysOf = (cmd, custom = {}) => (custom[cmd.id] !== undefined ? (custom[cmd.id] ? [custom[cmd.id]] : []) : cmd.keys);
const inMode = (cmd, basic) => !cmd.only || (cmd.only === 'basic') === basic;

/** Commands (in this mode) that `combo` would trigger, other than `exceptId`. */
export function conflicts(combo, custom, basic, exceptId) {
  return COMMANDS.filter((c) => c.id !== exceptId && inMode(c, basic) && keysOf(c, custom).includes(combo));
}

/** Install the custom-shortcut layer (once, in the editor). */
export function useCustomShortcuts() {
  useEffect(() => {
    const onKey = (e) => {
      const s = S();
      const custom = s.prefs.shortcuts;
      if (!custom || !Object.keys(custom).length || !s.doc) return;
      const t = e.target;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable) return;
      if (t.closest?.('[role="dialog"]')) return;
      const combo = comboOf(e);
      if (!combo) return;
      const basic = s.prefs.editorMode !== 'advanced';
      const changed = COMMANDS.filter((c) => custom[c.id] !== undefined && inMode(c, basic));
      const hit = changed.find((c) => custom[c.id] === combo);
      if (hit) {
        e.preventDefault();
        e.stopImmediatePropagation();
        hit.run();
        return;
      }
      // the key a command was moved away from: silent, unless an unchanged command still owns it
      const vacated = changed.some((c) => c.keys.includes(combo));
      const stillOwned = COMMANDS.some((c) => custom[c.id] === undefined && inMode(c, basic) && c.keys.includes(combo));
      if (vacated && !stillOwned) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
