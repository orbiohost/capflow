/*
 * Every text style, in one list (the Text panel and the inspector both show it).
 * A style: { id, name, category, text (the words new text starts with), sampleHi, sampleEn (tile
 * samples), style (text fields; `size` and `anim` only matter for new text) }.
 * Hindi fonts use only weights that ship in server/assets/fonts and load in the editor.
 */
import { devanagariMatch, hasDevanagari } from './engine/textLayout';

export const STYLE_CATEGORIES = ['Basic', 'Background', 'Hindi', 'Social / Hook', 'Devotional', 'Neon & glow', 'Elegant'];

const dark = 'rgba(0,0,0,0.72)';
const S = (id, name, category, text, sampleEn, sampleHi, style) => ({ id, name, category, text, sampleEn, sampleHi, style });

export const TEXT_STYLES = [
  // ---- Basic
  S('plain', 'Plain', 'Basic', 'Your text', 'Plain', 'सादा', { font: 'Montserrat', weight: 700, size: 80 }),
  S('title', 'Title', 'Basic', 'Title', 'Title', 'शीर्षक', { font: 'Montserrat', weight: 900, size: 130, shadow: true, anim: { in: 'pop' } }),
  S('subtitle', 'Subtitle', 'Basic', 'Subtitle', 'Subtitle', 'उपशीर्षक', { font: 'Montserrat', weight: 600, size: 64, shadow: true, anim: { in: 'slideUp' } }),
  S('shadow', 'Soft shadow', 'Basic', 'Your text', 'Shadow', 'छाया', { font: 'Poppins', weight: 800, size: 90, shadow: true, shadowColor: 'rgba(0,0,0,0.75)', shadowBlur: 14 }),
  S('outline', 'Outline', 'Basic', 'OUTLINE', 'OUTLINE', 'आउटलाइन', { font: 'Anton', weight: 400, size: 140, color: '#ffd60a', strokeColor: '#000000', strokeWidth: 6, anim: { in: 'bounce' } }),
  S('body', 'Body', 'Basic', 'Body text', 'Body text', 'साधारण पाठ', { font: 'Inter', weight: 500, size: 44 }),

  // ---- Background: two per shape, light and dark
  S('bg-block-light', 'Block light', 'Background', 'Boxed text', 'Boxed', 'बॉक्स', { font: 'Montserrat', weight: 700, size: 60, color: '#111111', background: true, bgMode: 'block', bgColor: '#ffffff', bgPadding: 18, bgRadius: 12 }),
  S('bg-block-dark', 'Block dark', 'Background', 'Boxed text', 'Boxed', 'बॉक्स', { font: 'Montserrat', weight: 700, size: 60, color: '#ffffff', background: true, bgMode: 'block', bgColor: dark, bgPadding: 18, bgRadius: 12 }),
  S('bg-fit-light', 'Fit lines light', 'Background', 'New video\nevery single Monday', 'Fit lines\nlike this', 'हर सोमवार\nनई वीडियो', { font: 'Poppins', weight: 700, size: 64, color: '#111111', background: true, bgMode: 'fit', bgColor: '#ffffff', bgPadding: 20, bgRadius: 14, bgAnim: 'grow' }),
  S('bg-fit-dark', 'Fit lines dark', 'Background', 'New video\nevery single Monday', 'Fit lines\nlike this', 'हर सोमवार\nनई वीडियो', { font: 'Poppins', weight: 700, size: 64, color: '#ffffff', background: true, bgMode: 'fit', bgColor: dark, bgPadding: 20, bgRadius: 14, bgAnim: 'grow' }),
  S('bg-bars-light', 'Line bars light', 'Background', 'One bar\nfor each line', 'One bar\neach line', 'हर लाइन\nअलग पट्टी', { font: 'Montserrat', weight: 800, size: 60, color: '#111111', background: true, bgMode: 'bars', bgGap: 10, bgColor: '#ffd60a', bgPadding: 16, bgRadius: 8 }),
  S('bg-bars-dark', 'Line bars dark', 'Background', 'One bar\nfor each line', 'One bar\neach line', 'हर लाइन\nअलग पट्टी', { font: 'Montserrat', weight: 800, size: 60, color: '#ffffff', background: true, bgMode: 'bars', bgGap: 10, bgColor: dark, bgPadding: 16, bgRadius: 8 }),
  S('bg-words-light', 'Word boxes light', 'Background', 'Every word boxed', 'Word boxes', 'हर शब्द', { font: 'Poppins', weight: 800, size: 60, color: '#111111', background: true, bgMode: 'words', bgGap: 10, bgColor: '#ffffff', bgPadding: 14, bgRadius: 10, bgAnim: 'pop' }),
  S('bg-words-dark', 'Word boxes dark', 'Background', 'Every word boxed', 'Word boxes', 'हर शब्द', { font: 'Poppins', weight: 800, size: 60, color: '#ffffff', background: true, bgMode: 'words', bgGap: 10, bgColor: '#ff3b5c', bgPadding: 14, bgRadius: 10, bgAnim: 'pop' }),
  S('bg-underline-light', 'Marker light', 'Background', 'Underline this', 'Marker', 'ज़रूरी बात', { font: 'Montserrat', weight: 800, size: 70, color: '#111111', background: true, bgMode: 'underline', bgColor: '#ffe14d', bgPadding: 14, bgRadius: 4, bgAnim: 'grow' }),
  S('bg-underline-dark', 'Marker dark', 'Background', 'Underline this', 'Marker', 'ज़रूरी बात', { font: 'Montserrat', weight: 800, size: 70, color: '#ffffff', shadow: true, background: true, bgMode: 'underline', bgColor: '#7c3aed', bgPadding: 14, bgRadius: 4, bgAnim: 'grow' }),

  // ---- Hindi
  S('hi-rashifal', 'राशिफल', 'Hindi', 'आज का राशिफल', 'Horoscope', 'आज का राशिफल', { font: 'Khand', weight: 700, size: 110, color: '#ffd60a', strokeColor: '#3b1d00', strokeWidth: 4, anim: { in: 'wordPop', inUnit: 'word' } }),
  S('hi-subah', 'शुभ प्रभात', 'Hindi', 'शुभ प्रभात', 'Good morning', 'शुभ प्रभात', { font: 'Hind', weight: 700, size: 100, color: '#fff3c4', shadow: true, shadowColor: 'rgba(255,140,0,0.8)', shadowBlur: 24, anim: { in: 'softBlur', inUnit: 'word' } }),
  S('hi-dhyan', 'ध्यान दें', 'Hindi', 'ध्यान दें!', 'Attention!', 'ध्यान दें!', { font: 'Anek Devanagari', weight: 800, size: 100, color: '#ffffff', background: true, bgMode: 'fit', bgColor: '#e11d48', bgPadding: 20, bgRadius: 12, bgAnim: 'grow' }),
  S('hi-nayi', 'नई वीडियो', 'Hindi', 'नई वीडियो', 'New video', 'नई वीडियो', { font: 'Mukta', weight: 700, size: 90, color: '#111111', background: true, bgMode: 'fit', bgColor: '#ffffff', bgPadding: 18, bgRadius: 14, anim: { in: 'wordRise', inUnit: 'word' } }),
  S('hi-khabar', 'खबर पट्टी', 'Hindi', 'ब्रेकिंग न्यूज़', 'Breaking', 'ब्रेकिंग न्यूज़', { font: 'Khand', weight: 700, size: 80, color: '#ffffff', background: true, bgMode: 'bars', bgGap: 8, bgColor: '#c1121f', bgPadding: 16, bgRadius: 4, anim: { in: 'lineSlide', inUnit: 'line' } }),
  S('hi-dekhen', 'ज़रूर देखें', 'Hindi', 'ज़रूर देखें', 'Must watch', 'ज़रूर देखें', { font: 'Noto Sans Devanagari', weight: 700, size: 90, color: '#ffd60a', strokeColor: '#000000', strokeWidth: 5, anim: { in: 'wordBounce', inUnit: 'word' } }),
  S('hi-tarika', 'आसान तरीका', 'Hindi', 'सबसे आसान तरीका', 'Easiest way', 'सबसे आसान तरीका', { font: 'Mukta', weight: 700, size: 80, color: '#111111', background: true, bgMode: 'underline', bgColor: '#7dd3fc', bgPadding: 12, bgRadius: 4, anim: { in: 'highlight', inUnit: 'word' } }),
  S('hi-dhanyavad', 'धन्यवाद', 'Hindi', 'धन्यवाद', 'Thank you', 'धन्यवाद', { font: 'Hind', weight: 600, size: 100, color: '#ffffff', shadow: true, shadowColor: 'rgba(0,0,0,0.7)', shadowBlur: 16, anim: { in: 'fade' } }),

  // ---- Social / Hook
  S('hook', 'Hook', 'Social / Hook', 'WAIT FOR IT', 'WAIT FOR IT', 'रुको ज़रा', { font: 'Anton', weight: 400, size: 120, color: '#ffffff', strokeColor: '#000000', strokeWidth: 6, uppercase: true, hiFont: 'Khand', anim: { in: 'wordPop', inUnit: 'word' } }),
  S('pov', 'POV', 'Social / Hook', 'POV: you finally\nstarted editing', 'POV: you\nstarted', 'POV: आपने\nशुरू किया', { font: 'Poppins', weight: 700, size: 58, color: '#111111', background: true, bgMode: 'fit', bgColor: '#ffffff', bgPadding: 18, bgRadius: 14, anim: { in: 'wordRise', inUnit: 'word' } }),
  S('hype', 'Hype', 'Social / Hook', 'NO WAY 😱', 'NO WAY', 'क्या बात', { font: 'Luckiest Guy', weight: 400, size: 120, color: '#ffd60a', strokeColor: '#000000', strokeWidth: 6, shadow: true, shadowColor: 'rgba(0,0,0,0.8)', shadowBlur: 0, hiFont: 'Anek Devanagari', anim: { in: 'bounce', loop: 'pulse' } }),
  S('red-tag', 'Red tag', 'Social / Hook', 'NEW DROP', 'NEW DROP', 'नया', { font: 'Inter', weight: 800, size: 54, letterSpacing: 3, color: '#ffffff', uppercase: true, background: true, bgMode: 'block', bgColor: '#ff3b30', bgPadding: 16, bgRadius: 999, hiFont: 'Mukta', anim: { in: 'slideRight' } }),
  S('subscribe', 'Subscribe', 'Social / Hook', 'Subscribe for more', 'Subscribe', 'सब्सक्राइब करें', { font: 'Montserrat', weight: 800, size: 64, color: '#ffffff', background: true, bgMode: 'fit', bgColor: '#ff0033', bgPadding: 18, bgRadius: 14, hiFont: 'Mukta', bgAnim: 'pop' }),
  S('comment', 'Comment', 'Social / Hook', 'Comment “YES” below 👇', 'Comment YES', 'कमेंट करें 👇', { font: 'Poppins', weight: 700, size: 58, color: '#111111', background: true, bgMode: 'words', bgGap: 10, bgColor: '#ffe14d', bgPadding: 12, bgRadius: 8, anim: { in: 'wordPop', inUnit: 'word' } }),
  S('big-number', 'Big number', 'Social / Hook', '3 TIPS', '3 TIPS', '3 टिप्स', { font: 'Bebas Neue', weight: 400, size: 200, color: '#ffffff', shadow: true, shadowColor: 'rgba(0,0,0,0.7)', shadowBlur: 20, hiFont: 'Khand', anim: { in: 'splitUpDown', inUnit: 'letter' } }),
  S('question', 'Question', 'Social / Hook', 'Did you know?', 'Did you know?', 'क्या आप जानते हैं?', { font: 'Montserrat', weight: 800, size: 70, color: '#ffffff', background: true, bgMode: 'bars', bgGap: 8, bgColor: '#2563eb', bgPadding: 16, bgRadius: 10, hiFont: 'Mukta', anim: { in: 'boxReveal', inUnit: 'line' } }),

  // ---- Devotional
  S('dev-ram', 'जय श्री राम', 'Devotional', 'जय श्री राम', 'Jai Shri Ram', 'जय श्री राम', { font: 'Anek Devanagari', weight: 800, size: 120, color: '#ff9933', strokeColor: '#5a1a00', strokeWidth: 4, shadow: true, shadowColor: 'rgba(255,153,51,0.7)', shadowBlur: 30, anim: { in: 'wordPop', inUnit: 'word' } }),
  S('dev-shiv', 'ॐ नमः शिवाय', 'Devotional', 'ॐ नमः शिवाय', 'Om Namah Shivaya', 'ॐ नमः शिवाय', { font: 'Hind', weight: 700, size: 100, color: '#e0f2fe', shadow: true, shadowColor: 'rgba(56,189,248,0.8)', shadowBlur: 30, anim: { in: 'softBlur', inUnit: 'word', inDuration: 1.2 } }),
  S('dev-mahadev', 'हर हर महादेव', 'Devotional', 'हर हर महादेव', 'Har Har Mahadev', 'हर हर महादेव', { font: 'Khand', weight: 700, size: 120, color: '#ffffff', strokeColor: '#7c2d12', strokeWidth: 5, anim: { in: 'splitUpDown', inUnit: 'word' } }),
  S('dev-radhe', 'राधे राधे', 'Devotional', 'राधे राधे', 'Radhe Radhe', 'राधे राधे', { font: 'Mukta', weight: 700, size: 100, color: '#fdf2f8', background: true, bgMode: 'fit', bgColor: 'rgba(190,24,93,0.85)', bgPadding: 20, bgRadius: 999, bgAnim: 'fade', anim: { in: 'fade', inDuration: 0.8 } }),
  S('dev-diwali', 'शुभ दीपावली', 'Devotional', 'शुभ दीपावली', 'Happy Diwali', 'शुभ दीपावली', { font: 'Anek Devanagari', weight: 800, size: 110, color: '#ffd166', shadow: true, shadowColor: 'rgba(255,170,0,0.9)', shadowBlur: 36, anim: { in: 'wordRise', inUnit: 'word', loop: 'pulse' } }),
  S('dev-mata', 'जय माता दी', 'Devotional', 'जय माता दी', 'Jai Mata Di', 'जय माता दी', { font: 'Noto Sans Devanagari', weight: 700, size: 100, color: '#ffffff', background: true, bgMode: 'bars', bgGap: 8, bgColor: '#b91c1c', bgPadding: 18, bgRadius: 10, anim: { in: 'lineSlide', inUnit: 'line' } }),

  // ---- Neon & glow
  S('neon-pink', 'Neon pink', 'Neon & glow', 'NEON', 'NEON', 'नियॉन', { font: 'Outfit', weight: 800, size: 120, color: '#ffe4f1', shadow: true, shadowColor: '#ff3377', shadowBlur: 40, hiFont: 'Mukta', anim: { in: 'blur', out: 'fade', loop: 'flicker', inDuration: 0.6, outDuration: 0.4 } }),
  S('neon-blue', 'Neon blue', 'Neon & glow', 'GLOW', 'GLOW', 'चमक', { font: 'Oswald', weight: 700, size: 120, color: '#e0f7ff', shadow: true, shadowColor: '#00b4ff', shadowBlur: 40, hiFont: 'Khand', anim: { in: 'softBlur', inUnit: 'letter' } }),
  S('cyber', 'Cyber', 'Neon & glow', 'CYBER', 'CYBER', 'साइबर', { font: 'Montserrat', weight: 800, size: 110, color: '#64d2ff', strokeColor: '#1e1b4b', strokeWidth: 3, shadow: true, shadowColor: '#bf5af2', shadowBlur: 20, hiFont: 'Mukta' }),
  S('gold-glow', 'Gold glow', 'Neon & glow', 'Golden', 'Golden', 'सुनहरा', { font: 'Playfair Display', weight: 700, size: 110, color: '#ffd77a', shadow: true, shadowColor: 'rgba(255,190,60,0.9)', shadowBlur: 32, anim: { in: 'fade', inDuration: 0.8 } }),

  // ---- Elegant
  S('serif-italic', 'Serif italic', 'Elegant', 'Elegant', 'Elegant', 'सुंदर', { font: 'Playfair Display', weight: 700, italic: true, size: 110, anim: { in: 'blur', inDuration: 0.8 } }),
  S('script', 'Script', 'Elegant', 'with love', 'with love', 'प्यार से', { font: 'Great Vibes', weight: 400, size: 130, shadow: true, shadowColor: 'rgba(0,0,0,0.5)', shadowBlur: 10, anim: { in: 'fade' } }),
  S('minimal', 'Minimal', 'Elegant', 'minimal', 'minimal', 'सरल', { font: 'Inter', weight: 400, size: 70, letterSpacing: 14, anim: { in: 'letters', inDuration: 0.9 } }),
  S('display-serif', 'Display serif', 'Elegant', 'Chapter One', 'Chapter One', 'पहला अध्याय', { font: 'DM Serif Display', weight: 400, size: 100, color: '#f5f0e6', shadow: true, shadowColor: 'rgba(0,0,0,0.6)', shadowBlur: 12, anim: { in: 'wordRise', inUnit: 'word' } }),
];

/** What every style starts from, so nothing of the old look is left behind. */
const STYLE_BASE = {
  color: '#ffffff', strokeColor: '#000000', strokeWidth: 0, shadow: false, shadowColor: 'rgba(0,0,0,0.6)', shadowBlur: 12,
  background: false, bgColor: 'rgba(0,0,0,0.6)', bgPadding: 18, bgPad: null, bgRadius: 12, bgMode: 'block', bgGap: 8, bgAnim: 'none',
  italic: false, uppercase: false, letterSpacing: 0, lineHeight: 1.15, weight: 700, hiFont: null,
};

/** The Hindi font a text needs: the style's choice, else a match for a font without Hindi letters. */
export function hiFontFor(text) {
  if (!hasDevanagari(text.content)) return text.hiFont ?? null;
  return text.hiFont || devanagariMatch(text.font);
}

/**
 * Put a style on a text model in place. The words stay; the size stays unless `fresh` (new text).
 * The style's animation replaces the old one only if it has one.
 */
export function applyTextStyle(text, st, { fresh = false } = {}) {
  const { size, anim, ...look } = st.style;
  Object.assign(text, structuredClone(STYLE_BASE), structuredClone(look));
  if (fresh && size) text.size = size;
  if (anim) text.anim = { in: 'none', out: 'none', loop: 'none', inDuration: 0.5, outDuration: 0.5, ...structuredClone(anim) };
  text.hiFont = hiFontFor(text);
  return text;
}

/** The fields of new text made from a style. */
export function styleTextFields(st, content = st.text) {
  const t = applyTextStyle({ content, anim: { in: 'none', out: 'none', loop: 'none', inDuration: 0.5, outDuration: 0.5 } }, st, { fresh: true });
  return t;
}

/** The tile sample: Hindi words for Hindi categories or when the user's text is Hindi. */
export const sampleOf = (st, hindi) => (hindi || st.category === 'Hindi' || st.category === 'Devotional' ? st.sampleHi : st.sampleEn);
