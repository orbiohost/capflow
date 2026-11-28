import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-dream-pop',
  name: 'Dream Pop',
  category: 'lyrics',
  tags: ['Glow', 'Pastel', 'Lowercase'],
  description: 'Pastel pink words that float up on a soft pink glow',
  mood: ['#831843', '#a855f7'],
  style: {
    fontFamily: 'Poppins',
    fontSize: 64,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FBCFE8',
    highlightColor: '#E9D5FF',
    highlightMode: 'word-swap',
    animation: 'float',
    ...glow('#F472B6', 12),
    ...layout({ words: 4, lines: 2, chars: 24, y: 56 }),
  },
});
