import { defineTemplate } from '../../define.js';
import { noShadow, lineBox, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-typed-verse',
  name: 'Typed Verse',
  category: 'lyrics',
  tags: ['Mono', 'Box', 'Typewriter'],
  description: 'Amber typewriter text on a dark subtitle bar, typed as it is sung',
  mood: ['#0c0a09', '#44403c'],
  style: {
    fontFamily: 'JetBrains Mono',
    fontSize: 50,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#FDE68A',
    highlightColor: '#FDE68A',
    highlightMode: 'none',
    animation: 'typewriter',
    ...noShadow,
    ...lineBox('#0C0A09', 0.75),
    ...layout({ words: 5, lines: 1, chars: 28, y: 78 }),
  },
});
