import { defineTemplate } from '../../define.js';
import { softShadow, layout } from '../../styles.js';

export default defineTemplate({
  id: 'cr-headline-stamp',
  name: 'Headline Stamp',
  category: 'creator',
  tags: ['Box', 'Caps', 'News'],
  description: 'Poster caps with a red box stamped onto each word',
  mood: ['#1c1917', '#7f1d1d'],
  style: {
    fontFamily: 'Staatliches',
    fontSize: 82,
    uppercase: true,
    letterSpacing: 3,
    textColor: '#FFFFFF',
    highlightColor: '#DC2626',
    highlightMode: 'box',
    animation: 'stamp',
    ...softShadow,
    ...layout({ words: 3, lines: 2, chars: 18, y: 72 }),
  },
});
