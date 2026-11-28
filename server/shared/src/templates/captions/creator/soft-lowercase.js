import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-soft-lowercase',
  name: 'Soft Lowercase',
  category: 'creator',
  tags: ['Minimal', 'Lowercase', 'Clean'],
  description: 'Quiet lowercase that rises in, for vlogs and aesthetic edits',
  mood: ['#3f3f46', '#a1a1aa'],
  style: {
    fontFamily: 'Figtree',
    fontSize: 54,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FFFFFF',
    highlightMode: 'none',
    animation: 'slide-up-fade',
    ...softShadow,
    ...layout({ words: 4, lines: 2, chars: 24, y: 76 }),
  },
});
