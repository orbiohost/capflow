import { defineTemplate } from '../../define.js';
import { noShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-ultra-candy',
  name: 'Ultra Candy',
  category: 'creator',
  tags: ['Slab', 'Outline', 'Fun'],
  description: 'Chunky lowercase slab with a deep-green outline that stretches',
  mood: ['#064e3b', '#10b981'],
  style: {
    fontFamily: 'Ultra',
    fontSize: 70,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FDE047',
    highlightMode: 'word-swap',
    animation: 'rubber-band',
    ...outline('#064E3B', 6),
    ...noShadow,
    ...layout({ words: 3, lines: 2, chars: 22, y: 68 }),
  },
});
