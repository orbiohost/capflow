import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-beast-mode',
  name: 'Beast Mode',
  category: 'creator',
  tags: ['Big', 'Outline', 'Caps'],
  description: 'Two huge outlined words, neon-green word that bounces',
  mood: ['#111827', '#14532d'],
  style: {
    fontFamily: 'Anton',
    fontSize: 104,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#FFFFFF',
    highlightColor: '#22FF00',
    highlightMode: 'word-swap',
    animation: 'bounce',
    ...outline('#000000', 6),
    ...hardShadow('#000000', 0, 6),
    ...layout({ words: 2, lines: 1, chars: 14, y: 58 }),
  },
});
