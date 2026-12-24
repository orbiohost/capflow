/*
 * Workspace presets. Basic = Premiere Pro style, Advanced = After Effects style. PRESET_INFO says what
 * each is for (the picker shows it) and which page of the page bar it belongs to.
 * Each preset builds a fresh dock tree (see dock.js); the user's changes are saved per mode in
 * prefs.dock and "Reset to saved layout" rebuilds the preset.
 */
import { col, group, row } from './dock';

// the bottom row every Basic workspace shares: bins | tools | timeline | meters
const editBottom = (left = ['project', 'effects', 'transitions', 'libraries', 'sound'], leftSize = 0.27) =>
  row([
    group(left),
    group(['tools'], { bare: true, fixed: 34 }),
    group(['timeline']),
    group(['meters'], { bare: true, fixed: 58 }),
  ], [leftSize, 0, 1 - leftSize, 0]);

// vertical video: the viewer takes the full height on the left, everything else sits beside it
const tallViewer = (left, right) => () => row([
  group(['program']),
  col([
    row([group(left), group(right)], [0.5, 0.5]),
    row([group(['tools'], { bare: true, fixed: 34 }), group(['timeline'])], [0, 1]),
  ], [0.56, 0.44]),
], [0.32, 0.68]);

export const BASIC_PRESETS = {
  'Vertical Video': tallViewer(['project', 'libraries', 'sound', 'effects', 'transitions', 'text'], ['properties', 'effectControls']),
  'Vertical Captions': tallViewer(['text', 'project'], ['properties']),
  Essentials: () => col([
    row([group(['project', 'libraries', 'sound', 'effects', 'transitions', 'text']), group(['program']), group(['properties'])], [0.27, 0.47, 0.26]),
    group(['timeline']),
  ], [0.6, 0.4]),
  Focus: () => col([group(['program']), group(['timeline'])], [0.72, 0.28]),
  'Dual Monitor': () => col([
    row([group(['source']), group(['program'])], [0.5, 0.5]),
    editBottom(['project', 'properties', 'effects', 'transitions', 'libraries', 'sound'], 0.3),
  ], [0.62, 0.38]),
  Editing: () => col([
    row([group(['source', 'effectControls', 'text']), group(['program']), group(['properties'])], [0.3, 0.45, 0.25]),
    editBottom(),
  ], [0.56, 0.44]),
  Assembly: () => row([
    group(['project', 'libraries', 'sound']),
    col([
      row([group(['source']), group(['program'])], [0.5, 0.5]),
      row([group(['tools'], { bare: true, fixed: 34 }), group(['timeline']), group(['meters'], { bare: true, fixed: 58 })], [0, 1, 0]),
    ], [0.55, 0.45]),
  ], [0.36, 0.64]),
  Color: () => col([
    row([group(['scopes']), group(['program']), group(['properties'])], [0.25, 0.47, 0.28]),
    editBottom(['project', 'effects', 'transitions']),
  ], [0.6, 0.4]),
  Effects: () => col([
    row([group(['effectControls', 'source']), group(['program']), group(['effects', 'transitions', 'properties'])], [0.3, 0.44, 0.26]),
    editBottom(['project', 'libraries', 'sound']),
  ], [0.58, 0.42]),
  Audio: () => col([
    row([group(['mixer', 'effectControls']), group(['program']), group(['properties', 'sound', 'libraries'])], [0.32, 0.4, 0.28]),
    editBottom(['project', 'effects', 'transitions']),
  ], [0.5, 0.5]),
  'Captions & Graphics': () => col([
    row([group(['text']), group(['program']), group(['properties', 'libraries', 'sound'])], [0.3, 0.44, 0.26]),
    editBottom(['project', 'effects', 'transitions', 'motion']),
  ], [0.58, 0.42]),
  Creator: () => col([
    row([group(['ai', 'templates', 'brand', 'record']), group(['program']), group(['properties'])], [0.3, 0.45, 0.25]),
    editBottom(['project', 'libraries', 'sound', 'effects', 'transitions', 'motion']),
  ], [0.56, 0.44]),
};

// After Effects style: Project / Effect Controls left, the Composition viewer, a column of small
// panels on the right (Info, Preview, Effects & Presets, Properties...), the layer timeline
// (with the Render Queue as a tab) across the bottom.
const aeRight = (top, bottom, split = 0.36) => col([group(top), group(bottom)], [split, 1 - split]);
const aeBottom = () => group(['timeline', 'renderQueue'], { active: 'timeline' });

export const ADVANCED_PRESETS = {
  // the composition takes the full height on the left; panels and the layer timeline sit beside it
  'Vertical Video': () => row([
    group(['program']),
    col([
      row([group(['project', 'effectControls']), group(['properties', 'effects', 'transitions', 'info', 'preview'])], [0.5, 0.5]),
      aeBottom(),
    ], [0.5, 0.5]),
  ], [0.32, 0.68]),
  Default: () => col([
    row([group(['project', 'effectControls']), group(['program']), aeRight(['info', 'preview'], ['effects', 'transitions', 'properties'])], [0.22, 0.56, 0.22]),
    aeBottom(),
  ], [0.58, 0.42]),
  Animation: () => col([
    row([group(['effectControls', 'project']), group(['program']), aeRight(['preview', 'info'], ['properties', 'effects'])], [0.24, 0.54, 0.22]),
    aeBottom(),
  ], [0.48, 0.52]),
  'Motion Tracking': () => col([
    row([group(['project', 'effectControls']), group(['program']), aeRight(['tracker', 'info'], ['preview', 'effects', 'properties'], 0.68)], [0.2, 0.56, 0.24]),
    aeBottom(),
  ], [0.6, 0.4]),
  Effects: () => col([
    row([group(['effectControls', 'project']), group(['program']), aeRight(['effects', 'preview'], ['info', 'properties'], 0.6)], [0.28, 0.48, 0.24]),
    aeBottom(),
  ], [0.58, 0.42]),
  Text: () => col([
    row([group(['project', 'effectControls']), group(['program']), aeRight(['properties'], ['libraries', 'sound', 'effects'], 0.6)], [0.2, 0.56, 0.24]),
    aeBottom(),
  ], [0.58, 0.42]),
  '3D': () => col([
    row([group(['effectControls', 'project']), group(['program']), aeRight(['info', 'preview'], ['properties', 'effects'])], [0.24, 0.54, 0.22]),
    aeBottom(),
  ], [0.56, 0.44]),
  Minimal: () => col([group(['program']), group(['timeline'])], [0.6, 0.4]),
};

// the picker's sections, in order ('Workspaces' holds any preset without a group)
export const PRESET_GROUPS = ['Vertical video', 'Everyday', 'By task', 'Workspaces'];
// tab: the tab Properties opens on in that workspace, when the selected clip has it ('captions': the
// caption style, when no clip is selected)
export const PRESET_INFO = {
  basic: {
    'Vertical Video': { group: 'Vertical video', page: 'edit', about: 'Tall preview for Reels, Shorts and TikTok' },
    'Vertical Captions': { group: 'Vertical video', page: 'text', tab: 'captions', about: 'Transcript and caption style by a tall preview' },
    Essentials: { group: 'Everyday', page: 'edit', about: 'Only media, preview, properties and timeline' },
    Focus: { group: 'Everyday', page: 'edit', about: 'Big preview and the timeline, nothing else' },
    Editing: { group: 'Everyday', page: 'edit', about: 'The full set, with a source monitor' },
    'Dual Monitor': { group: 'Everyday', page: 'edit', about: 'Large source and program, side by side' },
    Assembly: { group: 'By task', page: 'edit', about: 'Sort footage with a tall media bin' },
    Color: { label: 'Colour', group: 'By task', tab: 'color', about: 'Colour correction with scopes' },
    Effects: { group: 'By task', about: 'Effects library and Effect Controls' },
    Audio: { group: 'By task', tab: 'audio', about: 'Mixer, voice, music and clean-up' },
    'Captions & Graphics': { group: 'By task', page: 'text', about: 'Titles, captions and graphics' },
    Creator: { group: 'By task', about: 'AI tools, templates, brand kit, recording' },
  },
  advanced: {
    'Vertical Video': { group: 'Vertical video', about: 'Tall composition for Reels, Shorts and TikTok' },
    Default: { about: 'Project, composition and effects' },
    Animation: { about: 'A tall timeline for keyframes' },
    'Motion Tracking': { about: 'Tracker beside the composition' },
    Effects: { about: 'Effect Controls and the library' },
    Text: { tab: 'text', about: 'Text settings beside the composition' },
    '3D': { about: 'Layer controls beside a wide view' },
    Minimal: { about: 'Composition and timeline only' },
  },
};

// When a built-in preset changes: bump this and note the new number for that preset below, so
// layouts saved from the old one are rebuilt once and the other presets keep the user's changes.
export const PRESETS_VERSION = 6;
const CHANGED_IN = { 'Vertical Video': 3, 'Vertical Captions': 3, Default: 5, Text: 5 };
// 4: the Transitions tab, added to saved layouts as they are (see NEW_TABS in workspaces.js)
// 5: Advanced Default and Text: Paragraph merged into Character, Tracker out of Default, Transitions in
// 6: the Sound tab beside Libraries, added to saved layouts as they are
// (panels that moved into Properties need no new number: saved layouts are converted, see clean in workspaces.js)
export const isStalePreset = (name, v) => (v || 0) < (CHANGED_IN[name] || 2);

/** A workspace's name on screen (its key is what saved layouts hold). */
export const presetLabel = (mode, name) => PRESET_INFO[mode]?.[name]?.label || name;

export const presetsFor = (mode) => (mode === 'advanced' ? ADVANCED_PRESETS : BASIC_PRESETS);
export const defaultPreset = (mode) => (mode === 'advanced' ? 'Default' : 'Editing');
