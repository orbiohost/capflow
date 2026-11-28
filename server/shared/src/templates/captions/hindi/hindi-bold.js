import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hindi-bold',
  name: 'Hindi Bold',
  category: 'hindi',
  tags: ['Outline', 'Bold'],
  description: 'Bold Devanagari with a black outline and saffron spoken word',
  mood: ['#1c1917', '#9a3412'],
  style: {
    fontFamily: 'Noto Sans Devanagari',
    fontSize: 66,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FF9933',
    highlightMode: 'word-swap',
    animation: 'pop',
    ...outline('#000000', 4),
    ...hardShadow('#000000', 0, 5),
    ...layout({ words: 3, lines: 2, chars: 20, y: 70 }),
  },
});
