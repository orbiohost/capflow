import { defineTemplate } from '../../define.js';
import { hardShadow, outline, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-slab-hero',
  name: 'Slab Hero',
  category: 'creator',
  tags: ['Slab', 'Outline', 'Bold'],
  description: 'Western slab serif in cream, slammed in with an orange hit',
  mood: ['#292524', '#9a3412'],
  style: {
    fontFamily: 'Alfa Slab One',
    fontSize: 72,
    uppercase: true,
    letterSpacing: 1,
    textColor: '#FEF3C7',
    highlightColor: '#F97316',
    highlightMode: 'word-swap',
    animation: 'slam',
    ...outline('#1C1917', 4),
    ...hardShadow('#1C1917', 0, 7),
    ...layout({ words: 3, lines: 2, chars: 18, y: 70 }),
  },
});
