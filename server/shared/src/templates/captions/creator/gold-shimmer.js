import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-gold-shimmer',
  name: 'Gold Shimmer',
  category: 'creator',
  tags: ['Glow', 'Caps', 'Luxury'],
  description: 'Heavy white caps with a gold word that shimmers, for money and success clips',
  mood: ['#1c1917', '#78350f'],
  style: {
    fontFamily: 'Archivo Black',
    fontSize: 64,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#FFFFFF',
    highlightColor: '#FACC15',
    highlightMode: 'word-swap',
    animation: 'shimmer',
    ...glow('#CA8A04', 10),
    ...layout({ words: 3, lines: 2, chars: 18, y: 68 }),
  },
});
