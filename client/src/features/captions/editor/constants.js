/** Project statuses while the worker is rewriting the captions (the editor shows a progress screen). */
export const TRANSCRIBING_STATUSES = ['queued', 'extracting', 'transcribing', 'translating'];

/** Languages offered when re-transcribing. `accent` styles the selected card. */
export const TRANSCRIPTION_LANGUAGES = [
  {
    value: 'hi',
    flag: '🇮🇳',
    title: 'Hindi (हिन्दी)',
    subtitle: 'Devanagari script',
    accent: 'border-indigo-500 bg-gradient-to-br from-indigo-500/20 to-purple-500/10 ring-indigo-500',
    check: 'bg-indigo-500 text-white',
  },
  {
    value: 'hinglish',
    flag: '🔤',
    title: 'Hinglish',
    badge: 'VIRAL',
    subtitle: 'Roman English letters',
    accent: 'border-amber-500 bg-gradient-to-br from-amber-500/20 to-orange-500/10 ring-amber-500',
    check: 'bg-amber-500 text-zinc-950',
  },
  {
    value: 'en',
    flag: '🇬🇧',
    title: 'English',
    subtitle: 'Standard English',
    accent: 'border-indigo-500 bg-gradient-to-br from-indigo-500/20 to-cyan-500/10 ring-indigo-500',
    check: 'bg-indigo-500 text-white',
  },
  {
    value: 'auto',
    flag: '🌐',
    title: 'Auto Detect',
    subtitle: 'Detects the spoken language',
    accent: 'border-indigo-500 bg-gradient-to-br from-indigo-500/20 to-violet-500/10 ring-indigo-500',
    check: 'bg-indigo-500 text-white',
  },
];

/** Fonts bundled in /assets/fonts (the renderer can only use these). */
export const FONT_OPTIONS = [
  { value: 'Montserrat', label: 'Montserrat (Modern Bold)' },
  { value: 'Poppins', label: 'Poppins (Clean Geometric)' },
  { value: 'Anton', label: 'Anton (Hormozi Impact)' },
  { value: 'Bebas Neue', label: 'Bebas Neue (Tall Condensed)' },
  { value: 'Bangers', label: 'Bangers (Comic / Loud)' },
  { value: 'Inter', label: 'Inter (Sleek Minimal)' },
  { value: 'Inter Tight ExtraBold', label: 'Inter Tight (Tight Heavy)' },
  { value: 'Bricolage Grotesque ExtraBold', label: 'Bricolage Grotesque (Modern Heavy)' },
  { value: 'Space Grotesk', label: 'Space Grotesk (Tech)' },
  { value: 'Syne ExtraBold', label: 'Syne (Wide Art)' },
  { value: 'Unbounded ExtraBold', label: 'Unbounded (Rounded Wide)' },
  { value: 'Archivo Black', label: 'Archivo Black (Block)' },
  { value: 'Saira Condensed ExtraBold', label: 'Saira Condensed (Mega)' },
  { value: 'Staatliches', label: 'Staatliches (Stamp)' },
  { value: 'Alfa Slab One', label: 'Alfa Slab One (Slab)' },
  { value: 'Ultra', label: 'Ultra (Heavy Slab)' },
  { value: 'Abril Fatface', label: 'Abril Fatface (Editorial)' },
  { value: 'Playfair Display', label: 'Playfair Display (Serif)' },
  { value: 'Playfair Display Italic', label: 'Playfair Display Italic (Romantic)' },
  { value: 'Instrument Serif', label: 'Instrument Serif (Soft Editorial)' },
  { value: 'Instrument Serif Italic', label: 'Instrument Serif Italic (Accent)' },
  { value: 'Monoton', label: 'Monoton (Neon Lines)' },
  { value: 'Righteous', label: 'Righteous (Retro)' },
  { value: 'Bungee', label: 'Bungee (Signage)' },
  { value: 'Luckiest Guy', label: 'Luckiest Guy (Cartoon)' },
  { value: 'Figtree', label: 'Figtree (Friendly)' },
  { value: 'Josefin Sans', label: 'Josefin Sans (Geometric)' },
  { value: 'JetBrains Mono', label: 'JetBrains Mono (Code)' },
  { value: 'Caveat', label: 'Caveat (Handwritten)' },
  { value: 'Permanent Marker', label: 'Permanent Marker (Marker Pen)' },
  { value: 'Mrs Saint Delafield', label: 'Mrs Saint Delafield (Signature)' },
  { value: 'Pacifico', label: 'Pacifico (Script)' },
  { value: 'Great Vibes', label: 'Great Vibes (Calligraphy)' },
  { value: 'Noto Sans Devanagari', label: 'Noto Sans Devanagari (Hindi)' },
  { value: 'Hind', label: 'Hind (Devanagari / Hinglish)' },
  { value: 'Mukta', label: 'Mukta (Modern Indic)' },
  { value: 'Anek Devanagari ExtraBold', label: 'Anek Devanagari (Hindi Heavy)' },
  { value: 'Khand', label: 'Khand (Hindi Condensed)' },
  { value: 'Rozha One', label: 'Rozha One (Hindi Poster)' },
  { value: 'Kalam', label: 'Kalam (Hindi Handwritten)' },
];

/** Word animations live in @framity/shared so the schema, editor and worker agree. */
export { ANIMATION_GROUPS } from '@framity/shared';

export const HIGHLIGHT_MODES = [
  { value: 'word-swap', label: 'Color Swap' },
  { value: 'scale', label: 'Scale Up' },
  { value: 'karaoke', label: 'Karaoke Wipe' },
  { value: 'box', label: 'Pill Box' },
];

export const HINDI_PRESET_ID = 'hindi-bold';

/** SaaS presets are recognised by their id prefix. */
export const isSaasPreset = (presetId) => presetId.startsWith('saas-');
