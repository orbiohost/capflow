import { defineTemplate } from '../../define.js';
import { hardShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'lyric-one-word',
  name: 'One Word Drop',
  category: 'lyrics',
  tags: ['Big', 'Caps', 'Hype'],
  description: 'One giant word at a time, slammed in on the beat',
  mood: ['#18181b', '#7f1d1d'],
  style: {
    fontFamily: 'Bebas Neue',
    fontSize: 150,
    uppercase: true,
    letterSpacing: 2,
    textColor: '#FFFFFF',
    highlightColor: '#FFFFFF',
    highlightMode: 'none',
    animation: 'slam',
    ...hardShadow('#E11D48', 7, 7),
    ...layout({ words: 1, lines: 1, chars: 14, y: 50 }),
  },
});
