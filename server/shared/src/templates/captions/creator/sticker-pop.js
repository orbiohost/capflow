import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-sticker',
  name: 'Sticker Pop',
  category: 'creator',
  tags: ['Sticker', 'Outline', 'Fun'],
  description: 'Dark text with a fat white sticker border that jiggles',
  mood: ['#ec4899', '#f59e0b'],
  style: {
    fontFamily: 'Luckiest Guy',
    fontSize: 84,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#1E1B4B',
    highlightColor: '#DB2777',
    highlightMode: 'word-swap',
    animation: 'jelly',
    ...outline('#FFFFFF', 9),
    ...hardShadow('#000000', 0, 6),
    ...layout({ words: 3, lines: 2, chars: 20, y: 66 }),
  },
});
