import { defineTemplate } from '../../define.js';
import { glow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hi-mukta-soft',
  name: 'Mukta Soft',
  category: 'hindi',
  tags: ['Glow', 'Clean'],
  description: 'Rounded modern Hindi with a cyan glow that swells gently',
  mood: ['#083344', '#155e75'],
  style: {
    fontFamily: 'Mukta',
    fontSize: 62,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#F1F5F9',
    highlightColor: '#67E8F9',
    highlightMode: 'scale',
    animation: 'slide-up-spring',
    ...glow('#0891B2', 12),
    ...layout({ words: 4, lines: 2, chars: 22, y: 68 }),
  },
});
