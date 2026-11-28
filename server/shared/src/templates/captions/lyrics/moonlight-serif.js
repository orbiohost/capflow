import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-moonlight',
  name: 'Moonlight Serif',
  category: 'lyrics',
  tags: ['Serif', 'Glow', 'Italic'],
  description: 'Italic serif lines with a lavender glow for slow songs',
  mood: ['#1e1b4b', '#4c1d95'],
  style: {
    fontFamily: 'Playfair Display',
    fontSize: 70,
    italic: true,
    uppercase: false,
    letterSpacing: 0.5,
    textColor: '#E9D5FF',
    highlightColor: '#FFFFFF',
    highlightMode: 'word-swap',
    animation: 'fade-in',
    ...glow('#A855F7', 18),
    ...layout({ words: 4, lines: 2, chars: 26, y: 50 }),
  },
});
