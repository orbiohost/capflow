// Hindi (Devanagari) text: does a text have it, and which font draws it.
// eslint-disable-next-line no-misleading-character-class -- ranges of code points, not combined letters
const DEVANAGARI = /[\u0900-\u097F\uA8E0-\uA8FF]/;
/** True when the text has Devanagari letters (Hindi, Marathi, Sanskrit...). */
export const hasDevanagari = (text) => DEVANAGARI.test(text || '');

/** Fonts in the editor that have Devanagari letters. */
export const DEVANAGARI_FONTS = ['Noto Sans Devanagari', 'Hind', 'Mukta', 'Poppins', 'Khand', 'Anek Devanagari', 'Anek Devanagari ExtraBold'];
export const hasDevanagariLetters = (font) => DEVANAGARI_FONTS.includes(font);

// fonts without Hindi letters, by look: tall bold display fonts, heavy display fonts, clean sans
const CONDENSED = ['Anton', 'Bebas Neue', 'Oswald', 'Staatliches', 'Saira Condensed', 'Inter Tight', 'Righteous'];
const HEAVY = ['Archivo Black', 'Alfa Slab One', 'Bangers', 'Luckiest Guy', 'Bungee', 'Ultra', 'Fredoka', 'Abril Fatface'];
const CLEAN = ['Inter', 'Montserrat', 'Nunito', 'Outfit', 'Plus Jakarta Sans', 'Figtree', 'Josefin Sans', 'JetBrains Mono', 'DM Serif Display'];

/**
 * The Devanagari font that goes with a font that has no Hindi letters (null when it has them):
 * bold display → Khand (condensed) or Anek Devanagari (heavy), clean → Mukta, else Noto Sans Devanagari.
 */
export function devanagariMatch(font) {
  if (!font || hasDevanagariLetters(font)) return null;
  if (CONDENSED.includes(font)) return 'Khand';
  if (HEAVY.includes(font)) return 'Anek Devanagari';
  if (CLEAN.includes(font)) return 'Mukta';
  return 'Noto Sans Devanagari';
}
