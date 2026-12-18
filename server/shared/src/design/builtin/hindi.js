import { defineDesign, fadeOut, key, layout, look, motion, soft } from './define.js';

const d = (o) => defineDesign({ category: 'hindi', ...o });

// Devanagari is never split into letters, so these move whole words. Fonts: see DEVANAGARI_FONTS.
export default [
  d({
    id: 'fx-sur',
    name: 'Sur',
    tags: ['Karaoke', 'Scrolling', 'Songs'],
    description: 'Hindi lyrics that scroll like a music app and fill as they are sung',
    mood: ['#3b0764', '#db2777'],
    sample: 'रात भर तारों से बातें की हमने चाँद भी सुनता रहा',
    context: { prev: 1, next: 2, opacity: 36, blur: 4, scale: 92, gap: 24, scroll: 650 },
    fit: true,
    base: { fontFamily: 'Mukta', fontWeight: 800, fontSize: 88, textColor: '#FFFFFF', highlightColor: '#FFFFFF', ...layout({ words: 4, lines: 1, chars: 34, y: 50, align: 'left', linger: 2 }) },
    wordStyles: [look('text', 'all', { fill: { color: '$text', opacity: 42 }, sweep: { color: '$highlight', soft: 20 } })],
  }),
  d({
    id: 'fx-filmi-poster',
    name: 'Filmi Poster',
    tags: ['Poster', 'Gold', 'Bold'],
    description: 'Old film poster lettering in gold that punches in word by word',
    mood: ['#450a0a', '#b45309'],
    sample: 'ये कहानी अभी बाकी है',
    fit: true,
    base: { fontFamily: 'Rozha One', fontSize: 116, textColor: '#FFF4CF', highlightColor: '#FFB627', outlineColor: '#3A0A00', ...layout({ words: 3, lines: 2, chars: 14, y: 62, linger: 0.4, spacing: 0.95 }) },
    wordStyles: [
      look('gold', 'all', { fill: { type: 'linear', color: '$text', color2: '$highlight', angle: 90 }, strokes: [{ color: '$outline', width: 5 }], shadows: [{ color: '$outline', opacity: 100, x: 0, y: 10, blur: 0, depth: 10 }] }),
      look('waiting', 'all:upcoming', { opacity: 0 }),
    ],
    motion: [motion('word', 'wordActive', 300, [key(0, { scale: 150, opacity: 0, blur: 10 }, 'backOut'), key(1, { scale: 100, opacity: 100, blur: 0 })]), fadeOut],
  }),
  d({
    id: 'fx-diary',
    name: 'Diary',
    tags: ['Handwritten', 'Shayari'],
    description: 'Handwritten lines for shayari and love notes, in Hindi or Hinglish',
    mood: ['#1c1917', '#a16207'],
    sample: 'दिल की बात ज़ुबान तक',
    smooth: 380,
    fit: true,
    base: { fontFamily: 'Kalam', fontSize: 92, textColor: '#FFFDF5', highlightColor: '#FFC2D1', ...layout({ words: 3, lines: 2, chars: 18, y: 56, linger: 0.7, spacing: 0.95 }) },
    wordStyles: [
      look('text', 'all', { shadows: [soft] }),
      look('waiting', 'all:upcoming', { opacity: 0, blur: 6, transform: { y: 10 } }),
      look('now', 'all:active', { fill: { color: '$highlight' } }),
      look('line-under', 'emphasis:spoken', { box: { color: '$highlight', opacity: 85, shape: 'underline', padX: 4, padY: 0, radius: 6, rotation: -1 } }),
    ],
    motion: [motion('block', 'captionOut', 300, [key(0, { opacity: 100 }, 'easeIn'), key(1, { opacity: 0 })])],
  }),
];
