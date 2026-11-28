import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-glitch',
  name: 'Glitch Signal',
  category: 'creator',
  tags: ['Glitch', 'Glow', 'Tech'],
  description: 'Signage caps that glitch in, cyan glow and magenta hit',
  mood: ['#020617', '#312e81'],
  style: {
    fontFamily: 'Bungee',
    fontSize: 60,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#E0F2FE',
    highlightColor: '#FF2BD6',
    highlightMode: 'word-swap',
    animation: 'glitch',
    ...glow('#22D3EE', 12),
    ...layout({ words: 3, lines: 2, chars: 20, y: 62 }),
  },
});
