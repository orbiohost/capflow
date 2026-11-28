import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-neon-nights',
  name: 'Neon Nights',
  category: 'lyrics',
  tags: ['Neon', 'Glow', 'Caps'],
  description: 'Flickering cyan neon with a pink hook word',
  mood: ['#020617', '#083344'],
  style: {
    fontFamily: 'Righteous',
    fontSize: 76,
    uppercase: true,
    letterSpacing: 3,
    textColor: '#67E8F9',
    highlightColor: '#F0ABFC',
    highlightMode: 'word-swap',
    animation: 'neon-flicker',
    ...glow('#06B6D4', 20),
    ...layout({ words: 3, lines: 2, chars: 20, y: 50 }),
  },
});
