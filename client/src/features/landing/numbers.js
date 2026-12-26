// The numbers the home page shows, counted from the app's own lists so they never get old.
// Only for server pages: the lists are large and the browser doesn't need them.
import { TEMPLATES } from '@framity/shared';
import { TRANSITIONS } from '@framity/shared/studio/catalog';
import { LAYER_EFFECTS, MOTION_GRAPHICS } from '@framity/shared/studio/layerCatalog';
import { MOVES } from '@framity/shared/studio/moves';
import { SOUND_EFFECTS } from '@framity/shared/studio/soundEffects';
import { VOICES, VOICE_EMOTIONS, VOICE_STYLES } from '@framity/shared/studio/voices';

const down = (n) => `${Math.floor(n / 10) * 10}+`; // 281 -> "280+"

export const NUMBERS = {
  templates: TEMPLATES.length,
  transitions: down(TRANSITIONS.length),
  effects: down(LAYER_EFFECTS.length),
  moves: Object.values(MOVES).reduce((sum, list) => sum + list.length, 0),
  motion: MOTION_GRAPHICS.length,
  voices: VOICES.length,
  voiceEmotions: VOICE_EMOTIONS.length,
  voiceStyles: VOICE_STYLES.length,
  sounds: SOUND_EFFECTS.length,
};

// Voices with a play button: [id, name, how it sounds]
export const VOICE_SAMPLES = ['asha', 'vikram', 'zara', 'mohan', 'emma', 'henry'].map((id) => VOICES.find((v) => v[0] === id)).filter(Boolean).map((v) => v.slice(0, 3));
