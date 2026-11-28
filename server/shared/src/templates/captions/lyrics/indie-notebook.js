import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-indie-notebook',
  name: 'Indie Notebook',
  category: 'lyrics',
  tags: ['Handwritten', 'Lowercase'],
  description: 'Left-aligned handwriting that swings gently',
  mood: ['#1c1917', '#57534e'],
  style: {
    fontFamily: 'Caveat',
    fontSize: 88,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#F5F5F4',
    highlightColor: '#7DD3FC',
    alignment: 'left',
    highlightMode: 'word-swap',
    animation: 'swing',
    ...softShadow,
    ...layout({ words: 4, lines: 2, chars: 24, y: 72 }),
  },
});
