import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-rap-bars',
  name: 'Rap Bars',
  category: 'lyrics',
  tags: ['Outline', 'Caps', 'Hype'],
  description: 'Heavy outlined bars that build up and shake on every word',
  mood: ['#111827', '#854d0e'],
  style: {
    fontFamily: 'Anton',
    fontSize: 96,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#FFFFFF',
    highlightColor: '#FACC15',
    highlightMode: 'word-swap',
    animation: 'shake',
    wordReveal: true,
    ...outline('#000000', 6),
    ...hardShadow('#000000', 0, 8),
    ...layout({ words: 3, lines: 2, chars: 18, y: 60 }),
  },
});
