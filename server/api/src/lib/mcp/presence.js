// What the editor shows while an assistant works: who it is, what it is doing in plain words, and
// which clips its cursor should go to.
import { CAPTIONS } from './safeArea.js';

const LABELS = {
  get_project: 'Reading the project',
  get_clip: 'Reading a clip',
  get_captions: 'Reading the captions',
  get_editor_state: 'Checking where you are',
  get_frame: 'Looking at the picture',
  get_frames: 'Looking through the frames',
  check_safe_area: 'Checking the safe area',
  update_project: 'Changing the project settings',
  duplicate_project: 'Copying the project',
  add_media: 'Uploading a file',
  get_upload_link: 'Uploading a file',
  add_media_clip: 'Adding media',
  add_text: 'Adding a title',
  update_clip: 'Changing a clip',
  move_clip: 'Moving a clip',
  trim_clip: 'Trimming a clip',
  split_clips: 'Splitting clips',
  delete_clips: 'Deleting clips',
  duplicate_clips: 'Duplicating clips',
  set_transition: 'Adding a transition',
  transition_all: 'Adding transitions',
  add_effect: 'Adding an effect',
  remove_effect: 'Removing an effect',
  set_filter: 'Applying a colour look',
  set_keyframes: 'Animating',
  animate_clips: 'Animating',
  add_track: 'Adding a track',
  update_track: 'Changing a track',
  keyframe_assistant: 'Reworking keyframes',
  sequence_layers: 'Putting layers in sequence',
  audio_to_keyframes: 'Listening to the sound',
  add_marker: 'Adding a marker',
  update_captions: 'Editing captions',
  set_social_guide: 'Setting the safe area guide',
  move_into_safe_area: 'Moving into the safe area',
  add_shape: 'Drawing a shape',
  update_shape: 'Changing a shape',
  import_svg: 'Bringing in a drawing',
  edit_shape_contents: 'Editing a shape',
  animate_along_path: 'Animating along a curve',
  set_motion_path: 'Shaping a motion path',
  morph_shape: 'Morphing a shape',
  style_words: 'Styling words',
  add_motion: 'Adding an animated graphic',
  update_motion: 'Changing an animated graphic',
  add_map: 'Adding a map',
  update_map: 'Changing a map',
  add_layer: 'Adding a layer',
  set_layer: 'Changing layer settings',
  set_mask: 'Masking a layer',
  add_layer_effect: 'Adding an effect',
  update_layer_effect: 'Changing an effect',
  set_expression: 'Writing an expression',
  get_transcript: 'Reading what is said',
  cut_ranges: 'Cutting parts out',
  remove_words: 'Cutting words out',
  remove_silence: 'Cutting the pauses',
  set_custom_shader: 'Writing a shader',
  review_video: 'Reviewing the video',
  preview_video: 'Making a preview',
  get_preview: 'Looking at the preview',
  run_script: 'Running a script',
  save_checkpoint: 'Saving a checkpoint',
  list_checkpoints: 'Looking at the checkpoints',
  restore_checkpoint: 'Going back to a checkpoint',
  make_composition: 'Making a composition',
  place_composition: 'Adding a composition',
  rename_composition: 'Renaming a composition',
  set_composition_size: 'Resizing a composition', set_composition_timing: 'Setting how long a composition is',
  replace_media: 'Replacing media',
  interpret_footage: 'Changing footage settings',
  get_hooks: 'Looking at a composition\'s hooks',
  add_hook: 'Adding a hook',
  set_hook: 'Customizing a composition',
  remove_hook: 'Removing a hook',
  add_character: 'Adding a character',
  rig_limb: 'Rigging a limb',
  set_limb: 'Changing a limb',
  make_composition_independent: 'Making a composition independent',
  explode_text: 'Splitting text into pieces',
  text_to_shapes: 'Turning text into shapes',
  text_to_masks: 'Turning text into masks',
  add_device_mockup: 'Adding a mockup',
  add_cursor: 'Moving the mouse',
  set_layout: 'Lining things up',
  auto_zoom: 'Zooming in on clicks',
  add_scene: 'Building a scene',
  set_text_animator: 'Animating the letters',
  set_control: 'Setting up a slider',
  set_data: 'Bringing in data',
  add_data_chart: 'Drawing a chart',
  align_clips: 'Lining clips up',
  grade_color: 'Grading the colours',
  track_video: 'Tracking the video',
  cut_out_photo: 'Cutting out a photo',
  remove_object: 'Removing an object',
  ai_video: 'Running an AI model on a video',
  make_captions: 'Listening to the speech',
  detect_beats: 'Finding the beats',
  add_sfx: 'Adding sound effects',
  add_music: 'Adding music',
  generate_sound: 'Making a sound',
  add_voiceover: 'Recording the voice',
  update_voiceover: 'Recording the voice again',
  set_cloner: 'Repeating a layer',
  import_figma: 'Bringing in a Figma frame',
  check_work: 'Waiting for the result',
  delete_tracks: 'Deleting tracks',
  delete_markers: 'Deleting markers',
  batch_edit: 'Editing',
  request_export: 'Opening Export',
  get_brand_kit: 'Looking at your brand kit',
  apply_brand_kit: 'Putting your brand on it',
  search_storage: 'Looking in Storage',
  add_storage_file: 'Adding a file from Storage',
  list_reel_templates: 'Looking at the templates',
  add_reel_template: 'Adding a template',
  use_skill: 'Making it, step by step',
};

const short = (s, n = 40) => {
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

export function labelFor(tool, args = {}) {
  if (tool === 'add_text' && args.text) return `Adding "${short(args.text)}"`;
  if ((tool === 'add_media' || tool === 'get_upload_link') && typeof args.name === 'string' && args.name) return `Uploading "${short(args.name, 28)}"`;
  if (tool === 'run_script' && typeof args.label === 'string' && args.label) return short(args.label, 36);
  if (args.preview && tool === 'remove_words') return 'Looking for words to cut';
  if (args.preview && tool === 'remove_silence') return 'Looking for pauses';
  if (tool === 'set_transition' && args.type == null) return 'Removing a transition';
  if (tool === 'set_filter' && args.filter == null) return 'Removing a colour look';
  if (tool === 'set_keyframes' && typeof args.property === 'string') return `Animating ${short(args.property, 24)}`;
  if (tool === 'add_shape' && typeof args.name === 'string' && args.name) return `Drawing "${short(args.name, 24)}"`;
  if (tool === 'set_mask' && args.delete) return 'Removing a mask';
  if (tool === 'set_expression' && args.code === null) return 'Removing an expression';
  if (tool === 'batch_edit' && Array.isArray(args.edits)) return `Making ${args.edits.length} edit${args.edits.length === 1 ? '' : 's'}`;
  return LABELS[tool] || 'Working';
}

/** The clips a call is about, from what was asked and (afterwards) what came back. */
export function targetsOf(args = {}, result = null) {
  const ids = [args.clip_id, ...(Array.isArray(args.clip_ids) ? args.clip_ids : []), ...(Array.isArray(args.ids) ? args.ids : [])];
  if (result) ids.push(result.clip_id, ...(result.new_clip_ids || []), ...(Array.isArray(result.moved) ? result.moved.map((m) => m.id) : []));
  // "$1.clip_id" in a batch stands for a clip that does not exist yet
  return [...new Set(ids.filter((id) => typeof id === 'string' && id && id.length <= 80 && !id.startsWith('$')))].slice(0, 12);
}

const aboutCaptions = (tool) => tool === 'update_captions' || tool === 'get_captions';

/** One entry of the assistant's activity: { tool, label, targets, time }. */
export function activity(tool, args, result) {
  const targets = targetsOf(args, result);
  const time = [args?.time, args?.start, result?.start].find((t) => Number.isFinite(t));
  return { tool, label: labelFor(tool, args), targets: targets.length ? targets : aboutCaptions(tool) ? [CAPTIONS] : [], ...(time !== undefined ? { time } : {}) };
}

/** A short name for the cursor: "Claude", "ChatGPT", or what the user called the token. */
export function agentName(record) {
  const name = String(record?.name || '').trim();
  if (/chatgpt|openai/i.test(name)) return 'ChatGPT';
  if (/^claude\b/i.test(name)) return short(name.replace(/\s*\(.*\)$/, ''), 24);
  return short(name || 'AI assistant', 24);
}
