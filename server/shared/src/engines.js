/**
 * Speech engines users can pick. Only these branded names are ever shown in the UI;
 * which model runs behind each id is a worker detail (server/worker/capflow_worker/config.py).
 * The id is stored on Project.modelQuality.
 */
export const ENGINES = [
  {
    id: 'studio',
    name: 'CapFlow Studio',
    tagline: 'Precise word timing',
    description: 'Best for Hindi, Hinglish and talking-head videos.',
    badge: 'RECOMMENDED',
  },
  {
    id: 'nova',
    name: 'CapFlow Nova',
    tagline: 'Next-gen recognition',
    description: 'Great with music, songs, fast speech and noisy audio.',
    badge: 'NEW',
  },
];

export const DEFAULT_ENGINE = 'studio';

/** Any stored value (including legacy ones such as "large-v3") -> a known engine id. */
export const normalizeEngine = (value) => (ENGINES.some((e) => e.id === value) ? value : DEFAULT_ENGINE);

export const getEngine = (value) => ENGINES.find((e) => e.id === normalizeEngine(value));

/** Languages captions can be translated into (handled by the worker's translation job). */
export const TRANSLATION_TARGETS = [
  { value: 'en', flag: '🇬🇧', title: 'English', subtitle: 'Translate to English' },
  { value: 'hi', flag: '🇮🇳', title: 'Hindi', subtitle: 'हिन्दी (Devanagari)' },
  { value: 'hinglish', flag: '🔤', title: 'Hinglish', subtitle: 'Hindi in Roman letters' },
];

// ── Upload choices: spoken language + writing system ────────────────────────────────────

/** Languages Nova understands; Studio understands all of SPOKEN_LANGUAGES. */
export const NOVA_LANGUAGES = ['hi', 'en', 'es', 'fr', 'de', 'it', 'pt', 'ja', 'ko', 'ru', 'ar'];

/** Spoken languages offered at upload, most used first. */
export const SPOKEN_LANGUAGES = [
  { code: 'auto', name: 'Auto-detect', native: '', flag: '🌐' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी', flag: '🇮🇳' },
  { code: 'en', name: 'English', native: '', flag: '🇬🇧' },
  { code: 'bn', name: 'Bengali', native: 'বাংলা', flag: '🇮🇳' },
  { code: 'mr', name: 'Marathi', native: 'मराठी', flag: '🇮🇳' },
  { code: 'ta', name: 'Tamil', native: 'தமிழ்', flag: '🇮🇳' },
  { code: 'te', name: 'Telugu', native: 'తెలుగు', flag: '🇮🇳' },
  { code: 'gu', name: 'Gujarati', native: 'ગુજરાતી', flag: '🇮🇳' },
  { code: 'kn', name: 'Kannada', native: 'ಕನ್ನಡ', flag: '🇮🇳' },
  { code: 'ml', name: 'Malayalam', native: 'മലയാളം', flag: '🇮🇳' },
  { code: 'pa', name: 'Punjabi', native: 'ਪੰਜਾਬੀ', flag: '🇮🇳' },
  { code: 'ur', name: 'Urdu', native: 'اردو', flag: '🇵🇰' },
  { code: 'ne', name: 'Nepali', native: 'नेपाली', flag: '🇳🇵' },
  { code: 'es', name: 'Spanish', native: 'Español', flag: '🇪🇸' },
  { code: 'fr', name: 'French', native: 'Français', flag: '🇫🇷' },
  { code: 'de', name: 'German', native: 'Deutsch', flag: '🇩🇪' },
  { code: 'it', name: 'Italian', native: 'Italiano', flag: '🇮🇹' },
  { code: 'pt', name: 'Portuguese', native: 'Português', flag: '🇧🇷' },
  { code: 'ru', name: 'Russian', native: 'Русский', flag: '🇷🇺' },
  { code: 'ar', name: 'Arabic', native: 'العربية', flag: '🇸🇦' },
  { code: 'tr', name: 'Turkish', native: 'Türkçe', flag: '🇹🇷' },
  { code: 'id', name: 'Indonesian', native: 'Bahasa Indonesia', flag: '🇮🇩' },
  { code: 'ja', name: 'Japanese', native: '日本語', flag: '🇯🇵' },
  { code: 'ko', name: 'Korean', native: '한국어', flag: '🇰🇷' },
  { code: 'zh', name: 'Chinese', native: '中文', flag: '🇨🇳' },
];

export const engineSupportsLanguage = (engineId, code) =>
  normalizeEngine(engineId) !== 'nova' || code === 'auto' || NOVA_LANGUAGES.includes(code);

/**
 * How the captions are written. What's possible depends on the spoken language:
 *   native   the language's own script (all languages)
 *   roman    Hindi written in Latin letters ("Hinglish"); Hindi speech only
 *   english  transcribed, then translated to English with the timing kept; Hindi speech only
 * With Auto-detect, roman/english assume the speech is Hindi.
 */
export const WRITING_SYSTEMS = [
  { id: 'native', name: 'Native script', example: 'नमस्ते दोस्तों', description: "Written in the language's own script" },
  { id: 'roman', name: 'Romanised (Hinglish)', example: 'namaste doston', description: 'Hindi in Latin letters, the way people type it' },
  { id: 'english', name: 'English translation', example: 'hello friends', description: 'Translated to English, word timing kept' },
];

const HINDI_ONLY = ['roman', 'english'];

/** Which writing systems a spoken language can use: [{ ...system, available, note }] */
export function writingOptionsFor(spoken) {
  return WRITING_SYSTEMS.map((system) => {
    if (!HINDI_ONLY.includes(system.id)) return { ...system, available: true };
    if (spoken === 'hi') return { ...system, available: true };
    if (spoken === 'auto') return { ...system, available: true, note: 'Treats the speech as Hindi' };
    if (spoken === 'en' && system.id === 'english') return { ...system, available: false, note: 'Already English' };
    return { ...system, available: false, note: 'Available for Hindi speech' };
  });
}

/**
 * The user's choice -> what the worker does.
 *   language     transcription language ('hinglish' = Hindi written in Roman letters)
 *   translateTo  set when captions are translated right after transcription
 * Unsupported combinations fall back to the native script.
 */
export function resolveLanguageChoice(spoken, writing) {
  const code = SPOKEN_LANGUAGES.some((l) => l.code === spoken) ? spoken : 'auto';
  const option = writingOptionsFor(code).find((o) => o.id === writing);
  if (!option?.available || writing === 'native') return { language: code, translateTo: null };
  if (writing === 'roman') return { language: 'hinglish', translateTo: null };
  return { language: 'hi', translateTo: 'en' };
}
