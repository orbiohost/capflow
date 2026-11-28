import { defineTemplate } from '../../define.js';
import { noShadow, lineBox, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-podcast',
  name: 'Podcast Clean',
  category: 'creator',
  tags: ['Clean', 'Box', 'Podcast'],
  description: 'Readable sentence case on a navy strip, sky-blue spoken word',
  mood: ['#0f172a', '#1e3a8a'],
  style: {
    fontFamily: 'Inter',
    fontSize: 50,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FFFFFF',
    highlightColor: '#38BDF8',
    highlightMode: 'word-swap',
    animation: 'fade-in',
    ...noShadow,
    ...lineBox('#0F172A', 0.82),
    ...layout({ words: 6, lines: 2, chars: 30, y: 80 }),
  },
});
