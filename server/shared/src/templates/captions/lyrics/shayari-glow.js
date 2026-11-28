import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-shayari',
  name: 'Shayari Glow',
  category: 'lyrics',
  tags: ['Glow', 'Hindi', 'Soft'],
  description: 'Indigo-glow Hindi lines that blur in word by word',
  sample: 'हर लम्हा तेरे नाम',
  mood: ['#1e1b4b', '#3730a3'],
  style: {
    fontFamily: 'Hind',
    fontSize: 66,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#C7D2FE',
    highlightColor: '#F9A8D4',
    highlightMode: 'word-swap',
    animation: 'blur-reveal',
    wordReveal: true,
    ...glow('#818CF8', 14),
    ...layout({ words: 4, lines: 2, chars: 22, y: 52 }),
  },
});
