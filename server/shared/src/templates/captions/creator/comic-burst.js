import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-comic-burst',
  name: 'Comic Burst',
  category: 'creator',
  tags: ['Comic', 'Outline', 'Caps'],
  description: 'Yellow comic lettering with an inked outline and pink punch',
  mood: ['#1e3a8a', '#2563eb'],
  style: {
    fontFamily: 'Bangers',
    fontSize: 96,
    uppercase: true,
    letterSpacing: 2,
    textColor: '#FFE600',
    highlightColor: '#FF3366',
    highlightMode: 'word-swap',
    animation: 'elastic-pop',
    ...outline('#111827', 7),
    ...hardShadow('#111827', 6, 6),
    ...layout({ words: 2, lines: 1, chars: 14, y: 60 }),
  },
});
