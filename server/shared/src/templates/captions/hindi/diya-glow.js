import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hi-diya-glow',
  name: 'Diya Glow',
  category: 'hindi',
  tags: ['Glow', 'Soft', 'Festive'],
  description: 'Warm cream Hindi with a saffron diya glow, for festive and devotional videos',
  sample: 'खुशियों से भरा हो हर दिन',
  mood: ['#431407', '#c2410c'],
  style: {
    fontFamily: 'Hind',
    fontSize: 68,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFEDD5',
    highlightColor: '#FDE047',
    highlightMode: 'word-swap',
    animation: 'glow',
    ...glow('#EA580C', 16),
    ...layout({ words: 4, lines: 2, chars: 22, y: 56 }),
  },
});
