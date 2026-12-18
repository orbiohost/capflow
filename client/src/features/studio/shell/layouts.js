/*
 * Workspace presets. Basic = Premiere Pro style, Advanced = After Effects style.
 * Each preset builds a fresh dock tree (see dock.js); the user's changes are saved per mode in
 * prefs.dock and "Reset to saved layout" rebuilds the preset.
 */
import { col, group, row } from './dock';

// the bottom row every Basic workspace shares: bins | tools | timeline | meters
const editBottom = (left = ['project', 'effects', 'libraries'], leftSize = 0.27) =>
  row([
    group(left),
    group(['tools'], { bare: true, fixed: 34 }),
    group(['timeline']),
    group(['meters'], { bare: true, fixed: 58 }),
  ], [leftSize, 0, 1 - leftSize, 0]);

export const BASIC_PRESETS = {
  Editing: () => col([
    row([group(['source', 'effectControls', 'audioClip', 'text']), group(['program']), group(['properties', 'color', 'align'])], [0.3, 0.45, 0.25]),
    editBottom(),
  ], [0.56, 0.44]),
  Assembly: () => row([
    group(['project', 'libraries']),
    col([
      row([group(['source']), group(['program'])], [0.5, 0.5]),
      row([group(['tools'], { bare: true, fixed: 34 }), group(['timeline']), group(['meters'], { bare: true, fixed: 58 })], [0, 1, 0]),
    ], [0.55, 0.45]),
  ], [0.36, 0.64]),
  Color: () => col([
    row([group(['scopes']), group(['program']), group(['color', 'properties'])], [0.25, 0.47, 0.28]),
    editBottom(['project', 'effects']),
  ], [0.6, 0.4]),
  Effects: () => col([
    row([group(['effectControls', 'source']), group(['program']), group(['effects', 'properties'])], [0.3, 0.44, 0.26]),
    editBottom(['project', 'libraries']),
  ], [0.58, 0.42]),
  Audio: () => col([
    row([group(['mixer', 'audioClip', 'effectControls'], { active: 'mixer' }), group(['program']), group(['essentialSound', 'libraries', 'properties'], { active: 'essentialSound' })], [0.32, 0.4, 0.28]),
    editBottom(['project', 'effects']),
  ], [0.5, 0.5]),
  'Captions & Graphics': () => col([
    row([group(['text']), group(['program']), group(['properties', 'align', 'libraries'])], [0.3, 0.44, 0.26]),
    editBottom(['project', 'effects', 'motion']),
  ], [0.58, 0.42]),
  Creator: () => col([
    row([group(['ai', 'templates', 'brand', 'record']), group(['program']), group(['properties'])], [0.3, 0.45, 0.25]),
    editBottom(['project', 'libraries', 'effects', 'motion']),
  ], [0.56, 0.44]),
};

// After Effects style: Project / Effect Controls left, the Composition viewer, a column of small
// panels on the right (Info, Preview, Effects & Presets, Align, Character...), the layer timeline
// (with the Render Queue as a tab) across the bottom.
const aeRight = (top, bottom, split = 0.36) => col([group(top), group(bottom)], [split, 1 - split]);
const aeBottom = () => group(['timeline', 'renderQueue'], { active: 'timeline' });

export const ADVANCED_PRESETS = {
  Default: () => col([
    row([group(['project', 'effectControls']), group(['program']), aeRight(['info', 'preview'], ['effects', 'align', 'character', 'paragraph', 'tracker', 'properties'])], [0.22, 0.56, 0.22]),
    aeBottom(),
  ], [0.58, 0.42]),
  Animation: () => col([
    row([group(['effectControls', 'project']), group(['program']), aeRight(['preview', 'info'], ['properties', 'align', 'effects'])], [0.24, 0.54, 0.22]),
    aeBottom(),
  ], [0.48, 0.52]),
  'Motion Tracking': () => col([
    row([group(['project', 'effectControls']), group(['program']), aeRight(['tracker', 'info'], ['preview', 'effects', 'properties'], 0.5)], [0.2, 0.56, 0.24]),
    aeBottom(),
  ], [0.6, 0.4]),
  Effects: () => col([
    row([group(['effectControls', 'project']), group(['program']), aeRight(['effects', 'preview'], ['info', 'color', 'properties'], 0.6)], [0.28, 0.48, 0.24]),
    aeBottom(),
  ], [0.58, 0.42]),
  Text: () => col([
    row([group(['project', 'effectControls']), group(['program']), aeRight(['character', 'paragraph'], ['align', 'properties', 'libraries', 'effects'], 0.5)], [0.2, 0.56, 0.24]),
    aeBottom(),
  ], [0.58, 0.42]),
  '3D': () => col([
    row([group(['effectControls', 'project']), group(['program']), aeRight(['info', 'preview'], ['properties', 'align', 'effects'])], [0.24, 0.54, 0.22]),
    aeBottom(),
  ], [0.56, 0.44]),
  Minimal: () => col([group(['program']), group(['timeline'])], [0.6, 0.4]),
};

// bump when a built-in preset changes, so layouts saved from the old one are rebuilt once
export const PRESETS_VERSION = 2;

export const presetsFor = (mode) => (mode === 'advanced' ? ADVANCED_PRESETS : BASIC_PRESETS);
export const defaultPreset = (mode) => (mode === 'advanced' ? 'Default' : 'Editing');
