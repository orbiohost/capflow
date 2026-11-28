import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-karaoke-sweep',
  name: 'Karaoke Sweep',
  category: 'lyrics',
  tags: ['Karaoke', 'Clean'],
  description: 'Muted lines that fill with gold as each word is sung',
  mood: ['#0f172a', '#334155'],
  style: {
    fontFamily: 'Poppins',
    fontSize: 62,
    uppercase: false,
    letterSpacing: 0,
    textColor: '#94A3B8',
    highlightColor: '#FDE047',
    highlightMode: 'karaoke',
    animation: 'none',
    ...softShadow,
    ...layout({ words: 5, lines: 2, chars: 28, y: 72 }),
  },
});
