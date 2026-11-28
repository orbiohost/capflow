import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-love-letter',
  name: 'Love Letter',
  category: 'lyrics',
  tags: ['Script', 'Glow', 'Romantic'],
  description: 'Huge calligraphy that writes itself word by word',
  mood: ['#4c0519', '#9f1239'],
  style: {
    fontFamily: 'Great Vibes',
    fontSize: 104,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FDA4AF',
    highlightColor: '#FFFFFF',
    highlightMode: 'word-swap',
    animation: 'blur-reveal',
    wordReveal: true,
    ...glow('#E11D48', 14),
    ...layout({ words: 4, lines: 2, chars: 22, y: 50 }),
  },
});
