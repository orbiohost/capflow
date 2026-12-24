// The voices of "Text to voice" (Cueito Sona). Every voice speaks every language.
// [id, name, how it sounds, 'w' | 'm', tags]
export const VOICES = [
  ['asha', 'Asha', 'Warm young woman', 'w', ['indian']],
  ['kabir', 'Kabir', 'Calm young man', 'm', ['indian']],
  ['maya', 'Maya', 'Bright young woman', 'w', ['indian']],
  ['arjun', 'Arjun', 'Deep-voiced man', 'm', ['indian']],
  ['priya', 'Priya', 'Lively young woman', 'w', ['indian']],
  ['rohan', 'Rohan', 'Upbeat young man', 'm', ['indian']],
  ['ananya', 'Ananya', 'Soothing young woman', 'w', ['indian']],
  ['vikram', 'Vikram', 'News anchor', 'm', ['indian']],
  ['neha', 'Neha', 'Businesswoman, Indian English', 'w', ['indian']],
  ['dev', 'Dev', 'Relaxed man, Indian English', 'm', ['indian']],
  ['meera', 'Meera', 'Caring older woman', 'w', ['indian']],
  ['mohan', 'Mohan', 'Elderly storyteller', 'm', ['indian']],
  ['emma', 'Emma', 'Soft-spoken woman', 'w', []],
  ['james', 'James', 'British newsreader', 'm', []],
  ['olivia', 'Olivia', 'Elegant British woman', 'w', []],
  ['noah', 'Noah', 'Casual American man', 'm', []],
  ['grace', 'Grace', 'Kind elderly woman', 'w', []],
  ['henry', 'Henry', 'Elderly British narrator', 'm', []],
];
export const VOICE_IDS = VOICES.map(([id]) => id);
export const DEFAULT_VOICE = 'asha';

/** Ways to say it: [id, name, what the voice is told]. */
export const VOICE_MOODS = [
  ['normal', 'Normal', ''],
  ['cheerful', 'Cheerful', 'Speak in a cheerful, energetic and friendly way, with a smile.'],
  ['calm', 'Calm', 'Speak slowly, softly and calmly, with short pauses.'],
  ['news', 'News', 'Speak clearly and evenly, like a news reader.'],
  ['story', 'Story', 'Speak like a storyteller: expressive, with suspense and pauses.'],
  ['ad', 'Advert', 'Speak with confidence and energy, like a voice in an advert.'],
];

export const MAX_VOICE_TEXT = 5000; // characters in one line
export const MAX_VOICE_HINT = 300;
export const CHARS_PER_MINUTE = 1000; // how voices use the plan's AI minutes

/** AI minutes a text uses. Characters are counted as people count them (Hindi signs join their letter only on screen). */
export const voiceMinutes = (text) => Math.ceil(([...String(text).trim()].length / CHARS_PER_MINUTE) * 100) / 100;
