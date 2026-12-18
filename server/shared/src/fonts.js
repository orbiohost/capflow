/**
 * Caption fonts bundled in assets/fonts. The editor preview loads these exact files
 * and the renderer (libass) uses them too, so preview and export look the same.
 *
 * lineHeight = (winAscent + winDescent) / unitsPerEm. Browsers size text by the em,
 * libass by this line height, so the export must multiply the size by it.
 *
 * `file` / `weight` are the family's default face. Families with `weights` can also be drawn
 * at those weights (style.fontWeight); every other value means the default.
 *
 * Generated from the font files; after adding/changing a font, regenerate with:
 *   python -m framity_worker.captions.fonts   (run from server/worker)
 */
export const CAPTION_FONTS = {

  'Abril Fatface': { file: 'AbrilFatface-Regular.ttf', weight: 400, lineHeight: 1.3490 },

  'Alfa Slab One': { file: 'AlfaSlabOne-Regular.ttf', weight: 400, lineHeight: 1.5650 },

  'Anek Devanagari ExtraBold': { file: 'AnekDevanagari-ExtraBold.ttf', weight: 800, lineHeight: 1.7055 },

  'Anton': { file: 'Anton-Regular.ttf', weight: 400, lineHeight: 1.7334 },

  'Archivo Black': { file: 'ArchivoBlack-Regular.ttf', weight: 400, lineHeight: 1.3470 },

  'Bangers': { file: 'Bangers-Regular.ttf', weight: 400, lineHeight: 1.7570 },

  'Bebas Neue': { file: 'BebasNeue-Regular.ttf', weight: 400, lineHeight: 1.3000 },

  'Bricolage Grotesque ExtraBold': { file: 'BricolageGrotesque-ExtraBold.ttf', weight: 800, lineHeight: 1.5600 },

  'Bungee': { file: 'Bungee-Regular.ttf', weight: 400, lineHeight: 2.5740 },

  'Caveat': { file: 'Caveat-Bold.ttf', weight: 700, lineHeight: 1.2890,

    weights: { 400: { file: 'Caveat-Regular.ttf', lineHeight: 1.2890 }, 500: { file: 'Caveat-Medium.ttf', lineHeight: 1.2890 }, 600: { file: 'Caveat-SemiBold.ttf', lineHeight: 1.2890 }, 700: { file: 'Caveat-Bold.ttf', lineHeight: 1.2890 } } },

  'Figtree': { file: 'Figtree-Bold.ttf', weight: 700, lineHeight: 1.2010,

    weights: { 400: { file: 'Figtree-Regular.ttf', lineHeight: 1.2010 }, 500: { file: 'Figtree-Medium.ttf', lineHeight: 1.2010 }, 600: { file: 'Figtree-SemiBold.ttf', lineHeight: 1.2010 }, 700: { file: 'Figtree-Bold.ttf', lineHeight: 1.2010 }, 800: { file: 'Figtree-ExtraBold.ttf', lineHeight: 1.2010 }, 900: { file: 'Figtree-Black.ttf', lineHeight: 1.2010 } } },

  'Great Vibes': { file: 'GreatVibes-Regular.ttf', weight: 400, lineHeight: 1.7500 },

  'Hind': { file: 'Hind-Bold.ttf', weight: 700, lineHeight: 1.6010,

    weights: { 400: { file: 'Hind-Regular.ttf', lineHeight: 1.6010 }, 500: { file: 'Hind-Medium.ttf', lineHeight: 1.6010 }, 600: { file: 'Hind-SemiBold.ttf', lineHeight: 1.6010 }, 700: { file: 'Hind-Bold.ttf', lineHeight: 1.6010 } } },

  'Instrument Serif': { file: 'InstrumentSerif-Regular.ttf', weight: 400, lineHeight: 1.3000 },

  'Instrument Serif Italic': { file: 'InstrumentSerif-Italic.ttf', weight: 400, lineHeight: 1.3000 },

  'Inter': { file: 'Inter-Bold.ttf', weight: 700, lineHeight: 1.4302,

    weights: { 400: { file: 'Inter-Regular.ttf', lineHeight: 1.4302 }, 500: { file: 'Inter-Medium.ttf', lineHeight: 1.4302 }, 600: { file: 'Inter-SemiBold.ttf', lineHeight: 1.4302 }, 700: { file: 'Inter-Bold.ttf', lineHeight: 1.4302 }, 800: { file: 'Inter-ExtraBold.ttf', lineHeight: 1.4302 }, 900: { file: 'Inter-Black.ttf', lineHeight: 1.4302 } } },

  'Inter Tight ExtraBold': { file: 'InterTight-ExtraBold.ttf', weight: 800, lineHeight: 1.4243 },

  'JetBrains Mono': { file: 'JetBrainsMono-Bold.ttf', weight: 700, lineHeight: 1.3200,

    weights: { 400: { file: 'JetBrainsMono-Regular.ttf', lineHeight: 1.3200 }, 500: { file: 'JetBrainsMono-Medium.ttf', lineHeight: 1.3200 }, 600: { file: 'JetBrainsMono-SemiBold.ttf', lineHeight: 1.3200 }, 700: { file: 'JetBrainsMono-Bold.ttf', lineHeight: 1.3200 }, 800: { file: 'JetBrainsMono-ExtraBold.ttf', lineHeight: 1.3200 } } },

  'Josefin Sans': { file: 'JosefinSans-Bold.ttf', weight: 700, lineHeight: 1.5660,

    weights: { 400: { file: 'JosefinSans-Regular.ttf', lineHeight: 1.5660 }, 500: { file: 'JosefinSans-Medium.ttf', lineHeight: 1.5660 }, 600: { file: 'JosefinSans-SemiBold.ttf', lineHeight: 1.5660 }, 700: { file: 'JosefinSans-Bold.ttf', lineHeight: 1.5660 } } },

  'Kalam': { file: 'Kalam-Bold.ttf', weight: 700, lineHeight: 1.5940 },

  'Khand': { file: 'Khand-Bold.ttf', weight: 700, lineHeight: 1.5290,

    weights: { 400: { file: 'Khand-Regular.ttf', lineHeight: 1.5290 }, 500: { file: 'Khand-Medium.ttf', lineHeight: 1.5290 }, 600: { file: 'Khand-SemiBold.ttf', lineHeight: 1.5290 }, 700: { file: 'Khand-Bold.ttf', lineHeight: 1.5290 } } },

  'Luckiest Guy': { file: 'LuckiestGuy-Regular.ttf', weight: 400, lineHeight: 1.2256 },

  'Monoton': { file: 'Monoton-Regular.ttf', weight: 400, lineHeight: 1.5566 },

  'Montserrat': { file: 'Montserrat-Bold.ttf', weight: 700, lineHeight: 1.5620,

    weights: { 400: { file: 'Montserrat-Regular.ttf', lineHeight: 1.5620 }, 500: { file: 'Montserrat-Medium.ttf', lineHeight: 1.5620 }, 600: { file: 'Montserrat-SemiBold.ttf', lineHeight: 1.5620 }, 700: { file: 'Montserrat-Bold.ttf', lineHeight: 1.5620 }, 800: { file: 'Montserrat-ExtraBold.ttf', lineHeight: 1.5620 }, 900: { file: 'Montserrat-Black.ttf', lineHeight: 1.5620 } } },

  'Mrs Saint Delafield': { file: 'MrsSaintDelafield-Regular.ttf', weight: 400, lineHeight: 1.5250 },

  'Mukta': { file: 'Mukta-Bold.ttf', weight: 700, lineHeight: 1.6620,

    weights: { 400: { file: 'Mukta-Regular.ttf', lineHeight: 1.6620 }, 500: { file: 'Mukta-Medium.ttf', lineHeight: 1.6620 }, 600: { file: 'Mukta-SemiBold.ttf', lineHeight: 1.6620 }, 700: { file: 'Mukta-Bold.ttf', lineHeight: 1.6620 }, 800: { file: 'Mukta-ExtraBold.ttf', lineHeight: 1.6620 } } },

  'Noto Sans Devanagari': { file: 'NotoSansDevanagari-Bold.ttf', weight: 700, lineHeight: 1.9060,

    weights: { 400: { file: 'NotoSansDevanagari-Regular.ttf', lineHeight: 1.9060 }, 500: { file: 'NotoSansDevanagari-Medium.ttf', lineHeight: 1.9060 }, 600: { file: 'NotoSansDevanagari-SemiBold.ttf', lineHeight: 1.9060 }, 700: { file: 'NotoSansDevanagari-Bold.ttf', lineHeight: 1.9060 }, 800: { file: 'NotoSansDevanagari-ExtraBold.ttf', lineHeight: 1.9060 }, 900: { file: 'NotoSansDevanagari-Black.ttf', lineHeight: 1.9060 } } },

  'Pacifico': { file: 'Pacifico-Regular.ttf', weight: 400, lineHeight: 1.9350 },

  'Permanent Marker': { file: 'PermanentMarker-Regular.ttf', weight: 400, lineHeight: 1.4268 },

  'Playfair Display': { file: 'PlayfairDisplay-Bold.ttf', weight: 700, lineHeight: 1.4100,

    weights: { 400: { file: 'PlayfairDisplay-Regular.ttf', lineHeight: 1.4100 }, 500: { file: 'PlayfairDisplay-Medium.ttf', lineHeight: 1.4100 }, 600: { file: 'PlayfairDisplay-SemiBold.ttf', lineHeight: 1.4100 }, 700: { file: 'PlayfairDisplay-Bold.ttf', lineHeight: 1.4100 }, 800: { file: 'PlayfairDisplay-ExtraBold.ttf', lineHeight: 1.4100 }, 900: { file: 'PlayfairDisplay-Black.ttf', lineHeight: 1.4100 } } },

  'Playfair Display Italic': { file: 'PlayfairDisplay-BoldItalic.ttf', weight: 700, lineHeight: 1.4100 },

  'Poppins': { file: 'Poppins-Bold.ttf', weight: 700, lineHeight: 1.7620,

    weights: { 400: { file: 'Poppins-Regular.ttf', lineHeight: 1.7620 }, 500: { file: 'Poppins-Medium.ttf', lineHeight: 1.7620 }, 600: { file: 'Poppins-SemiBold.ttf', lineHeight: 1.7620 }, 700: { file: 'Poppins-Bold.ttf', lineHeight: 1.7620 }, 800: { file: 'Poppins-ExtraBold.ttf', lineHeight: 1.7620 }, 900: { file: 'Poppins-Black.ttf', lineHeight: 1.7620 } } },

  'Righteous': { file: 'Righteous-Regular.ttf', weight: 400, lineHeight: 1.2417 },

  'Rozha One': { file: 'RozhaOne-Regular.ttf', weight: 400, lineHeight: 1.4200 },

  'Saira Condensed ExtraBold': { file: 'SairaCondensed-ExtraBold.ttf', weight: 800, lineHeight: 1.5740 },

  'Space Grotesk': { file: 'SpaceGrotesk-Bold.ttf', weight: 700, lineHeight: 1.4420 },

  'Staatliches': { file: 'Staatliches-Regular.ttf', weight: 400, lineHeight: 1.3120 },

  'Syne ExtraBold': { file: 'Syne-ExtraBold.ttf', weight: 800, lineHeight: 1.4500 },

  'Ultra': { file: 'Ultra-Regular.ttf', weight: 400, lineHeight: 1.2827 },

  'Unbounded ExtraBold': { file: 'Unbounded-ExtraBold.ttf', weight: 800, lineHeight: 1.5480 },

};

/** Fonts with Devanagari glyphs; anything else falls back to Noto for Hindi text. */
export const DEVANAGARI_FONTS = ['Noto Sans Devanagari', 'Hind', 'Mukta', 'Poppins', 'Anek Devanagari ExtraBold', 'Khand', 'Rozha One', 'Kalam'];
export const DEVANAGARI_FALLBACK_FONT = 'Noto Sans Devanagari';

const DEVANAGARI_RE = /[ऀ-ॿ]/;

export function containsDevanagari(text) {
  return DEVANAGARI_RE.test(text);
}

/** The font that actually draws `text`: the chosen one, or the Devanagari fallback. */
export function effectiveCaptionFont(family, text) {
  return containsDevanagari(text) && !DEVANAGARI_FONTS.includes(family) ? DEVANAGARI_FALLBACK_FONT : family;
}

/** CSS font-family for the preview: the bundled file, then the Devanagari fallback. */
export function captionFontStack(family) {
  return `"Framity ${family}", "Framity ${DEVANAGARI_FALLBACK_FONT}", sans-serif`;
}

export const FONT_WEIGHT_LABELS = {
  400: 'Regular',
  500: 'Medium',
  600: 'SemiBold',
  700: 'Bold',
  800: 'ExtraBold',
  900: 'Black',
};

/** Weights a family can be drawn at ([] when it has only its one default file). */
export function fontWeightsFor(family) {
  return Object.keys(CAPTION_FONTS[family]?.weights ?? {}).map(Number);
}

/**
 * The weight `style` really draws at. A number the family has wins; anything else (old
 * projects store "800" for every font) means the family's default file. This is also the
 * CSS font-weight of the preview: single-file families are declared for every weight, and
 * the Devanagari fallback picks its face by it, just like the renderer does.
 */
export function captionFontWeight(family, weight) {
  const font = CAPTION_FONTS[family];
  if (font?.weights?.[weight]) return Number(weight);
  return font?.weights ? font.weight : 700;
}

export function fontLineHeight(family, weight) {
  const font = CAPTION_FONTS[family];
  return font?.weights?.[weight]?.lineHeight ?? font?.lineHeight ?? 1;
}

/** libass Fontsize that draws text the same size as CSS `font-size: cssPx`. */
export function assFontSize(family, cssPx, weight) {
  return Math.round(cssPx * fontLineHeight(family, weight));
}

/** Request bold only when the file really is bold, so libass never fakes it. */
export function isBoldFont(family) {
  return (CAPTION_FONTS[family]?.weight ?? 400) >= 600;
}
