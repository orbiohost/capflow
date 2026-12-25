import { VOICE_CHARS_PER_CREDIT } from '../billing.js';

// The voices of "Text to voice" (Cueito Sona). Every voice speaks every language.
// [id, name, how it sounds, 'w' | 'm', tags]
export const VOICES = [
  ['asha', 'Asha', 'Warm young woman', 'w', ['indian']],
  ['kabir', 'Kabir', 'Calm young man', 'm', ['indian']],
  ['maya', 'Maya', 'Bright young woman', 'w', ['indian']],
  ['arjun', 'Arjun', 'Deep-voiced man', 'm', ['indian']],
  ['priya', 'Priya', 'Cheerful young woman', 'w', ['indian']],
  ['rohan', 'Rohan', 'Friendly young man', 'm', ['indian']],
  ['ananya', 'Ananya', 'Soothing young woman', 'w', ['indian']],
  ['vikram', 'Vikram', 'News anchor', 'm', ['indian']],
  ['neha', 'Neha', 'Businesswoman, Indian English', 'w', ['indian']],
  ['dev', 'Dev', 'Relaxed man, Indian English', 'm', ['indian']],
  ['meera', 'Meera', 'Caring older woman', 'w', ['indian']],
  ['mohan', 'Mohan', 'Elderly storyteller', 'm', ['indian']],
  ['emma', 'Emma', 'Warm, gentle American woman', 'w', []],
  ['james', 'James', 'British newsreader', 'm', []],
  ['olivia', 'Olivia', 'Elegant British woman', 'w', []],
  ['noah', 'Noah', 'Casual American man', 'm', []],
  ['grace', 'Grace', 'Kind elderly woman', 'w', []],
  ['henry', 'Henry', 'Elderly British narrator', 'm', []],
  ['zara', 'Zara', 'Husky reel creator', 'w', ['indian']],
  ['veer', 'Veer', 'Bold promo announcer', 'm', ['indian']],
  ['riya', 'Riya', 'Clear app explainer', 'w', ['indian']],
  ['aarav', 'Aarav', 'Startup founder', 'm', ['indian']],
  ['kiara', 'Kiara', 'Playful trendsetter', 'w', ['indian']],
  ['jay', 'Jay', 'Radio jockey', 'm', ['indian']],
  ['tara', 'Tara', 'Fitness coach', 'w', ['indian']],
  ['ishaan', 'Ishaan', 'Cool and laid-back', 'm', ['indian']],
  ['chloe', 'Chloe', 'Friendly American woman', 'w', []],
  ['ethan', 'Ethan', 'Modern tech advert', 'm', []],
  ['nova', 'Nova', 'Sleek and cool', 'w', []],
  ['leo', 'Leo', 'Upbeat promo', 'm', []],
  ['ryan', 'Ryan', 'Sports commentator', 'm', []],
  ['sofia', 'Sofia', 'Podcast host', 'w', []],
];
export const VOICE_IDS = VOICES.map(([id]) => id);
export const DEFAULT_VOICE = 'asha';

/** The feeling a voice speaks with, and what the recording is for: [id, name]. The ids are Cueito's words. */
export const VOICE_EMOTIONS = [
  ['happy', 'Happy'], ['excited', 'Excited'], ['energetic', 'Energetic'], ['playful', 'Playful'], ['friendly', 'Friendly'], ['loving', 'Loving'],
  ['proud', 'Proud'], ['hopeful', 'Hopeful'], ['grateful', 'Grateful'], ['surprised', 'Surprised'], ['curious', 'Curious'], ['confident', 'Confident'],
  ['serious', 'Serious'], ['calm', 'Calm'], ['sleepy', 'Sleepy'], ['sad', 'Sad'], ['disappointed', 'Disappointed'], ['worried', 'Worried'],
  ['scared', 'Scared'], ['angry', 'Angry'], ['annoyed', 'Annoyed'], ['sarcastic', 'Sarcastic'], ['mysterious', 'Mysterious'], ['dramatic', 'Dramatic'],
  ['urgent', 'Urgent'], ['whisper', 'Whisper'],
];
export const VOICE_STYLES = [
  ['conversation', 'Conversation'], ['reel', 'Reel'], ['advert', 'Advert'], ['promo', 'Promo'], ['saas', 'App or software'], ['cool', 'Cool'],
  ['trailer', 'Film trailer'], ['podcast', 'Podcast'], ['story', 'Story'], ['audiobook', 'Audiobook'], ['news', 'News'], ['tutorial', 'Tutorial'],
  ['support', 'Customer support'], ['meditation', 'Meditation'], ['sports', 'Sports'],
];
export const EMOTION_IDS = VOICE_EMOTIONS.map(([id]) => id);
export const STYLE_IDS = VOICE_STYLES.map(([id]) => id);

/** How closely emotion, style and instructions are followed. */
export const VOICE_STRENGTH = { min: 0, max: 1, rest: 0.5 };
export const MAX_VOICE_SEED = 2147483647;

// "[happy] It worked! [whisper] Don't tell anyone.": the word in brackets is not said, it changes the voice from there on
const TAG = new RegExp(`\\[\\s*(${[...EMOTION_IDS, ...STYLE_IDS].join('|')})\\s*\\]`, 'gi');

/** The directions written inside a text, in order. */
export const voiceTags = (text) => [...String(text).matchAll(TAG)].map((m) => m[1].toLowerCase());
/** Only the words that are said. */
export const spokenWords = (text) => String(text).replace(TAG, ' ').replace(/[^\S\n]+/g, ' ').trim();

/** How fast (1 = the voice's own pace) and how high (semitones, 0 = its own) a voice speaks. Exact, unlike words. */
export const VOICE_SPEED = { min: 0.5, max: 2, rest: 1 };
export const VOICE_PITCH = { min: -6, max: 6, rest: 0 };

export const MAX_VOICE_TEXT = 5000; // characters in one line
export const MAX_VOICE_HINT = 300;

/** Characters as people count them (Hindi signs join their letter only on screen). */
export const voiceChars = (text) => [...String(text).trim()].length;
/** Credits for these texts said together, a text or a list. Rounded up once, so many short lines cost no more than one long one. */
export function voiceCredits(texts) {
  const chars = [].concat(texts).reduce((sum, t) => sum + voiceChars(t), 0);
  return chars ? Math.max(1, Math.ceil(chars / VOICE_CHARS_PER_CREDIT)) : 0;
}
