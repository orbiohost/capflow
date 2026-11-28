import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-luxe',
  name: 'Luxe Editorial',
  category: 'creator',
  tags: ['Serif', 'Caps', 'Luxury'],
  description: 'Wide-spaced serif caps with a gold spoken word',
  mood: ['#0c0a09', '#44403c'],
  style: {
    fontFamily: 'Playfair Display',
    fontSize: 60,
    uppercase: true,
    letterSpacing: 6,
    textColor: '#F5F5F4',
    highlightColor: '#D4AF37',
    highlightMode: 'word-swap',
    animation: 'fade-in',
    ...softShadow,
    ...layout({ words: 3, lines: 2, chars: 18, y: 72 }),
  },
});
