/*
 * What is filled in on the Sound panel. Kept here, not in the panel, so closing the tab or switching
 * page loses nothing, and other places can open it ready: a command, "Change and make again".
 */
import { create } from 'zustand';
import { DEFAULT_VOICE, VOICE_MOODS } from '@framity/shared/studio/voices';
import { KIT_EXAMPLE } from '@framity/shared/studio/soundKit';
import { MUSIC } from '../engine/catalog';

export const useSound = create(() => ({
  tab: 'voice', // voice | music | effects | code
  editing: null, // { projectId, clipId, name }: the next "add" gives this clip a new sound instead
  voice: { how: 'write', text: '', lines: null, id: DEFAULT_VOICE, mood: 'normal', hint: '', speed: 1, pitch: 0, show: 'all' }, // lines: captions, each at its own time
  music: { style: MUSIC[0][0], bpm: MUSIC[0][2], length: 'end', duck: true },
  effects: { peak: false },
  code: { code: KIT_EXAMPLE, duration: 1.6, seed: 1, role: 'sfx' },
}));

export const setSound = (page, change) => useSound.setState((s) => ({ [page]: { ...s[page], ...change } }));

/** Open the panel's page for a sound and fill in how it was made. */
export function fillFrom(made) {
  if (made.tool === 'voice') {
    const mood = VOICE_MOODS.find(([, , how]) => how === (made.instructions || ''))?.[0];
    useSound.setState({ tab: 'voice' });
    setSound('voice', { how: 'write', lines: null, text: made.text, id: made.voice, mood: mood || 'own', hint: mood ? '' : made.instructions, speed: made.speed ?? 1, pitch: made.pitch ?? 0 });
  } else if (made.tool === 'music') {
    useSound.setState({ tab: 'music' });
    setSound('music', { style: made.style, bpm: made.bpm, length: made.seconds });
  } else if (made.tool === 'code') {
    useSound.setState({ tab: 'code' });
    setSound('code', { code: made.code, duration: made.duration, seed: made.seed, role: made.role });
  } else useSound.setState({ tab: 'effects' });
}

/** The words a sound's maker is known by, or null for files and recordings. */
export const MADE_WITH = { voice: 'Text to voice', music: 'Music', sfx: 'Sound effects', code: 'Sound from code' };
