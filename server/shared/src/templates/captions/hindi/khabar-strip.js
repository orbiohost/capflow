import { defineTemplate } from '../../define.js';
import { noShadow, lineBox, layout } from '../../styles.js';

export default defineTemplate({
  id: 'hi-khabar',
  name: 'Khabar Strip',
  category: 'hindi',
  tags: ['Box', 'News'],
  description: 'Condensed Hindi on a red news strip, yellow spoken word',
  mood: ['#450a0a', '#991b1b'],
  style: {
    fontFamily: 'Khand',
    fontSize: 72,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#FACC15',
    highlightMode: 'word-swap',
    animation: 'slide-up',
    ...noShadow,
    ...lineBox('#B91C1C', 0.92),
    ...layout({ words: 4, lines: 2, chars: 22, y: 80 }),
  },
});
