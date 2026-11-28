import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hi-desi-tadka',
  name: 'Desi Tadka',
  category: 'hindi',
  tags: ['Box', 'Hinglish', 'Caps'],
  description: 'Hinglish caps with a saffron box that shakes on each word',
  sample: 'bhai ye toh kamaal hai',
  mood: ['#14532d', '#ea580c'],
  style: {
    fontFamily: 'Poppins',
    fontSize: 64,
    uppercase: true,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FF9933',
    highlightMode: 'box',
    animation: 'shake',
    ...softShadow,
    ...layout({ words: 3, lines: 2, chars: 18, y: 70 }),
  },
});
